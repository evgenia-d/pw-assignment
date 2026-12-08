import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { promptSchema, promptsResponseSchema } from "@/contract/prompts";
import { errorBodySchema } from "@/contract/run";
import { eq } from "drizzle-orm";
import { answers, claims, groupSources, projects, quotes } from "@/server/db/schema";
import type { RunContext } from "@/server/runs/context";
import { getPromptTable } from "@/server/read/prompt-table";
import { NOW, type TestDb, seededTestDb } from "@/server/testing/helpers";
import { JIRA_PROMPT, PRICE_PROMPT, SOC2_PROMPT, runScenario, scenarioContext } from "@/server/testing/scenario";
import { GET, POST } from "./route";

const g = globalThis as typeof globalThis & { __promptwatchRunContext?: RunContext };
let t: TestDb;
beforeEach(() => {
  t = seededTestDb();
  g.__promptwatchRunContext = scenarioContext(t.db);
});
afterEach(() => {
  delete g.__promptwatchRunContext;
  t.close();
});

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const get = (id = t.projectId) => GET(new Request("http://localhost/x"), params(id));
const body = async () => promptsResponseSchema.parse(await (await get()).json());
const post = (payload: unknown, id = t.projectId) => POST(new Request("http://localhost/x", { method: "POST", body: JSON.stringify(payload) }), params(id));
function rowOf<T extends { text: string }>(rows: T[], text: string): T {
  const row = rows.find((r) => r.text === text);
  if (!row) throw new Error(`no row ${text}`);
  return row;
}

describe("GET /api/projects/:id/prompts", () => {
  it("returns 404 for an unknown project", async () => {
    expect((await get("nope")).status).toBe(404);
  });

  it("lists every prompt with no cells before the first run", async () => {
    const b = await body();
    expect(b.run).toBeNull();
    expect(b.prompts).toHaveLength(8);
    expect(b.prompts.every((p) => p.cells.length === 0)).toBe(true);
  });

  it("says whether each prompt's own text names the brand", async () => {
    const b = await body();
    expect(rowOf(b.prompts, PRICE_PROMPT)).toMatchObject({ namesBrand: true });
    expect(rowOf(b.prompts, JIRA_PROMPT)).toMatchObject({ namesBrand: false });
  });

  it("lists providers without a key as not configured", async () => {
    expect((await body()).notConfigured).toEqual(["perplexity"]);
  });

  it("doesn't call a provider skipped when the shown run has its answers (the recorded run without keys)", async () => {
    await runScenario(t.db, t.projectId);
    expect(getPromptTable(t.db, t.projectId, [])?.notConfigured).toEqual(["perplexity"]);
  });

  it("counts an answer's conflicting claim mentions once per claim group", async () => {
    await runScenario(t.db, t.projectId);
    const b = await body();
    expect(b.providers.map((p) => p.provider)).toEqual(["anthropic", "openai"]);
    const price = rowOf(b.prompts, PRICE_PROMPT);
    expect(price.cells.find((c) => c.provider === "anthropic")).toMatchObject({ status: "succeeded", mentionsBrand: true, conflicting: 0 });
    // Two "$8" sentences, one group: one conflicting claim mention.
    expect(price.cells.find((c) => c.provider === "openai")).toMatchObject({ status: "succeeded", mentionsBrand: true, conflicting: 1 });
  });

  it("counts conflicts from quotes that still verify, not the stored outcome", async () => {
    await runScenario(t.db, t.projectId);
    const gpt = rowOf((await body()).prompts, PRICE_PROMPT).cells.find((c) => c.provider === "openai")?.answerId ?? "";
    const groupId = t.db.select({ g: claims.groupId }).from(claims).where(eq(claims.answerId, gpt)).get()?.g ?? "";
    for (const s of t.db.select({ id: groupSources.id }).from(groupSources).where(eq(groupSources.groupId, groupId)).all()) {
      t.db.update(quotes).set({ start: 0 }).where(eq(quotes.groupSourceId, s.id)).run();
    }
    expect(rowOf((await body()).prompts, PRICE_PROMPT).cells.find((c) => c.provider === "openai")).toMatchObject({ conflicting: 0 });
    expect(t.db.select().from(answers).where(eq(answers.id, gpt)).get()).toBeDefined();
  });

  it("marks an answer that doesn't name the brand and a failed one with its reason", async () => {
    await runScenario(t.db, t.projectId);
    const b = await body();
    expect(rowOf(b.prompts, JIRA_PROMPT).cells.find((c) => c.provider === "openai")).toMatchObject({ mentionsBrand: false });
    expect(rowOf(b.prompts, SOC2_PROMPT).cells.find((c) => c.provider === "openai")).toMatchObject({ status: "failed", errorType: "client" });
  });

  it("shows a prompt added after the run with no cells", async () => {
    await runScenario(t.db, t.projectId);
    await post({ text: "Does Linear have a mobile app?" });
    expect(rowOf((await body()).prompts, "Does Linear have a mobile app?").cells).toEqual([]);
  });
});

describe("POST /api/projects/:id/prompts", () => {
  it("adds a trimmed prompt at the end and returns 201", async () => {
    const res = await post({ text: "  Does Linear have a mobile app?  " });
    expect(res.status).toBe(201);
    expect(promptSchema.parse(await res.json())).toMatchObject({ text: "Does Linear have a mobile app?", position: 8 });
  });

  it("raises the stale banner", async () => {
    await post({ text: "Does Linear have a mobile app?" });
    expect(t.db.select({ at: projects.configChangedAt }).from(projects).get()?.at).not.toBe(NOW);
  });

  it("returns 400 for a prompt under 10 characters", async () => {
    const res = await post({ text: "  short   " });
    expect(res.status).toBe(400);
    expect(errorBodySchema.parse(await res.json()).error.message).toContain("at least 10");
  });

  it("returns 400 for a prompt over 500 characters", async () => {
    expect((await post({ text: "x".repeat(501) })).status).toBe(400);
  });

  it("returns 409 for a prompt already in the project", async () => {
    const res = await post({ text: ` ${PRICE_PROMPT}` });
    expect(res.status).toBe(409);
    expect(errorBodySchema.parse(await res.json()).error.code).toBe("duplicate_prompt");
  });

  it("returns 404 for an unknown project", async () => {
    expect((await post({ text: "Does Linear have a mobile app?" }, "nope")).status).toBe(404);
  });
});
