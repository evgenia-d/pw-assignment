import { and, count, eq, inArray } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { deletePromptResponseSchema, promptImpactSchema, promptSchema, promptsResponseSchema } from "@/contract/prompts";
import { errorBodySchema } from "@/contract/run";
import { answers, citations, claimGroups, claims, groupSources, projects, prompts, runs, snapshots } from "@/server/db/schema";
import type { RunContext } from "@/server/runs/context";
import { NOW, type TestDb, seededTestDb } from "@/server/testing/helpers";
import { JIRA_PROMPT, PRICE_PROMPT, runScenario, scenarioContext } from "@/server/testing/scenario";
import { GET as getTable } from "../../projects/[id]/prompts/route";
import { DELETE, GET, PATCH } from "./route";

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
const req = (method: string, payload?: unknown) => new Request("http://localhost/x", { method, ...(payload === undefined ? {} : { body: JSON.stringify(payload) }) });
const idOf = (text: string) => {
  const row = t.db.select({ id: prompts.id }).from(prompts).where(eq(prompts.text, text)).get();
  if (!row) throw new Error(`no prompt ${text}`);
  return row.id;
};
const answerCount = () => t.db.select({ n: count() }).from(answers).get()?.n ?? 0;
const groupCount = () => t.db.select({ n: count() }).from(claimGroups).get()?.n ?? 0;
const configChangedAt = () => t.db.select({ at: projects.configChangedAt }).from(projects).get()?.at;

describe("GET /api/prompts/:id", () => {
  it("returns what deleting it would remove", async () => {
    await runScenario(t.db, t.projectId);
    const res = await GET(req("GET"), params(idOf(PRICE_PROMPT)));
    // Two answers; Claude's $10 and GPT's $8 (two sentences, one group) are two claim mentions.
    expect(promptImpactSchema.parse(await res.json())).toMatchObject({ text: PRICE_PROMPT, answers: 2, claimMentions: 2 });
  });

  it("counts the runs its answers come from", async () => {
    await runScenario(t.db, t.projectId);
    await runScenario(t.db, t.projectId);
    const res = await GET(req("GET"), params(idOf(PRICE_PROMPT)));
    expect(promptImpactSchema.parse(await res.json())).toMatchObject({ answers: 4, runs: 2 });
  });

  it("returns 404 for an unknown prompt", async () => {
    expect((await GET(req("GET"), params("nope"))).status).toBe(404);
  });
});

describe("PATCH /api/prompts/:id", () => {
  it("edits the text in place and keeps the answers' prompt as asked", async () => {
    await runScenario(t.db, t.projectId);
    const id = idOf(PRICE_PROMPT);
    const res = await PATCH(req("PATCH", { text: "What does Linear cost per seat?" }), params(id));
    expect(res.status).toBe(200);
    expect(promptSchema.parse(await res.json())).toMatchObject({ id, text: "What does Linear cost per seat?" });
    const asked = t.db.select({ text: answers.promptText }).from(answers).where(eq(answers.promptId, id)).all();
    expect(asked.every((a) => a.text === PRICE_PROMPT)).toBe(true);
    expect(configChangedAt()).not.toBe(NOW);
  });

  it("leaves the stale banner alone when the text didn't change", async () => {
    expect((await PATCH(req("PATCH", { text: ` ${PRICE_PROMPT} ` }), params(idOf(PRICE_PROMPT)))).status).toBe(200);
    expect(configChangedAt()).toBe(NOW);
  });

  it("returns 409 for the text of another prompt", async () => {
    const res = await PATCH(req("PATCH", { text: JIRA_PROMPT }), params(idOf(PRICE_PROMPT)));
    expect(res.status).toBe(409);
    expect(errorBodySchema.parse(await res.json()).error.code).toBe("duplicate_prompt");
  });

  it("returns 400 for invalid text or unknown fields", async () => {
    expect((await PATCH(req("PATCH", { text: "short" }), params(idOf(PRICE_PROMPT)))).status).toBe(400);
    expect((await PATCH(req("PATCH", { text: PRICE_PROMPT, extra: 1 }), params(idOf(PRICE_PROMPT)))).status).toBe(400);
  });

  it("returns 404 for an unknown prompt", async () => {
    expect((await PATCH(req("PATCH", { text: "What does Linear cost per seat?" }), params("nope"))).status).toBe(404);
  });
});

describe("DELETE /api/prompts/:id", () => {
  it("deletes the prompt with its answers, claims and the claim groups left empty", async () => {
    await runScenario(t.db, t.projectId);
    const id = idOf(PRICE_PROMPT);
    const priceGroups = t.db
      .selectDistinct({ id: claims.groupId })
      .from(claims)
      .innerJoin(answers, eq(answers.id, claims.answerId))
      .where(eq(answers.promptId, id))
      .all()
      .flatMap((r) => (r.id ? [r.id] : []));
    expect(priceGroups).toHaveLength(2);
    const answersBefore = answerCount();

    const res = await DELETE(req("DELETE"), params(id));
    expect(res.status).toBe(200);
    expect(deletePromptResponseSchema.parse(await res.json())).toEqual({ deleted: { answers: 2, claimMentions: 2 } });
    expect(t.db.select().from(prompts).where(eq(prompts.id, id)).get()).toBeUndefined();
    expect(answerCount()).toBe(answersBefore - 2);
    // The $10 and $8 groups had no other claims: gone, with their checked pages.
    expect(t.db.select().from(claimGroups).where(inArray(claimGroups.id, priceGroups)).all()).toEqual([]);
    expect(t.db.select().from(groupSources).where(inArray(groupSources.groupId, priceGroups)).all()).toEqual([]);
    expect(configChangedAt()).not.toBe(NOW);
  });

  it("keeps a claim group that still has claims from other prompts", async () => {
    await runScenario(t.db, t.projectId);
    const before = groupCount();
    // Its "free plan" claims share a group with other prompts' answers.
    await DELETE(req("DELETE"), params(idOf("Is Linear good for product roadmaps?")));
    expect(groupCount()).toBe(before);
  });

  it("recounts cited-by on the pages of claim groups that survive", async () => {
    await runScenario(t.db, t.projectId);
    const free = t.db.select({ id: claimGroups.id }).from(claimGroups).where(eq(claimGroups.canonicalText, "Linear: available.")).get()?.id ?? "";
    // A stale count must not survive the delete; a remaining answer that cites the page still counts.
    t.db.update(groupSources).set({ citedByCount: 5 }).where(eq(groupSources.groupId, free)).run();
    const page = t.db.select({ id: groupSources.id, url: snapshots.normalizedUrl }).from(groupSources).innerJoin(snapshots, eq(snapshots.id, groupSources.snapshotId)).where(eq(groupSources.groupId, free)).get();
    const keeper = t.db.select({ id: answers.id }).from(answers).innerJoin(claims, eq(claims.answerId, answers.id)).where(and(eq(claims.groupId, free), eq(answers.promptText, "What does Linear's free plan include?"))).get();
    if (!page || !keeper) throw new Error("scenario changed");
    t.db.insert(citations).values({ answerId: keeper.id, url: page.url, normalizedUrl: page.url, sourceType: "own", position: 9 }).run();

    await DELETE(req("DELETE"), params(idOf("Is Linear good for product roadmaps?")));
    const counts = new Map(t.db.select({ id: groupSources.id, n: groupSources.citedByCount }).from(groupSources).where(eq(groupSources.groupId, free)).all().map((r) => [r.id, r.n]));
    expect(counts.get(page.id)).toBe(1);
    expect([...counts].filter(([id]) => id !== page.id).every(([, n]) => n === 0)).toBe(true);
  });

  it("removes the prompt's row from the Prompts tab", async () => {
    await runScenario(t.db, t.projectId);
    await DELETE(req("DELETE"), params(idOf(PRICE_PROMPT)));
    const table = promptsResponseSchema.parse(await (await getTable(req("GET"), params(t.projectId))).json());
    expect(table.prompts.map((p) => p.text)).not.toContain(PRICE_PROMPT);
  });

  it("returns 409 while a run is active and deletes nothing", async () => {
    t.db.insert(runs).values({ projectId: t.projectId, trigger: "run", status: "running", modelConfig: "{}", createdAt: NOW }).run();
    const res = await DELETE(req("DELETE"), params(idOf(PRICE_PROMPT)));
    expect(res.status).toBe(409);
    expect(errorBodySchema.parse(await res.json()).error.code).toBe("run_active");
    expect(t.db.select().from(prompts).where(eq(prompts.text, PRICE_PROMPT)).get()).toBeDefined();
  });

  it("returns 404 for an unknown prompt", async () => {
    expect((await DELETE(req("DELETE"), params("nope"))).status).toBe(404);
  });
});
