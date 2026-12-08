import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { answerDetailSchema } from "@/contract/answer-detail";
import { answerWarning } from "@/domain/answer-errors";
import { answers, claimGroups, claims, groupSources, prompts, quotes, runs, snapshots } from "@/server/db/schema";
import type { RunContext } from "@/server/runs/context";
import { NOW, type TestDb, seededTestDb } from "@/server/testing/helpers";
import { JIRA_PROMPT, PRICE_PROMPT, SOC2_PROMPT, runScenario, scenarioContext } from "@/server/testing/scenario";
import { GET } from "./route";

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

const get = (id: string) => GET(new Request("http://localhost/x"), { params: Promise.resolve({ id }) });
const detail = async (id: string) => answerDetailSchema.parse(await (await get(id)).json());
function answerId(promptText: string, provider: "anthropic" | "openai"): string {
  const row = t.db.select({ id: answers.id }).from(answers).where(and(eq(answers.promptText, promptText), eq(answers.provider, provider))).get();
  if (!row) throw new Error("no answer");
  return row.id;
}

describe("GET /api/answers/:id", () => {
  it("returns 404 for an unknown answer", async () => {
    expect((await get("nope")).status).toBe(404);
  });

  it("lists every warning on a succeeded answer, not only the first", async () => {
    await runScenario(t.db, t.projectId);
    const id = answerId(PRICE_PROMPT, "anthropic");
    const stored = answerWarning({ unreadable: true, truncated: true, searchFailed: false });
    t.db.update(answers).set({ errorType: stored.errorType, errorMessage: stored.errorMessage }).where(eq(answers.id, id)).run();
    expect((await detail(id)).warnings).toEqual(["unreadable_body", "truncated"]);
  });

  it("returns a conflicting claim with what the deciding page says and the spans of every claim in the group", async () => {
    await runScenario(t.db, t.projectId);
    const d = await detail(answerId(PRICE_PROMPT, "openai"));
    expect(d.claims).toHaveLength(1);
    const claim = d.claims?.[0];
    expect(claim).toMatchObject({ status: "conflicting", text: "Linear Basic costs $8 per user per month.", pageSays: { url: "https://linear.app/pricing" } });
    expect(claim?.pageSays?.value).toMatch(/^\$10/);
    // Both "$8" sentences are underlined, each exactly at its stored span.
    expect(claim?.spans.map((s) => d.plainText?.slice(s.start, s.end))).toEqual(["Linear Basic costs $8 per user per month.", "Linear Basic costs $8 per user per month, billed monthly."]);
  });

  it("says when the brand's own pages disagree with each other (Needs update)", async () => {
    await runScenario(t.db, t.projectId);
    const id = answerId(PRICE_PROMPT, "openai");
    expect((await detail(id)).claims?.[0]).toMatchObject({ status: "conflicting", needsUpdate: false });
    // Another own page of the $8 group now supports it, with a quote that is on that page.
    const groupId = t.db.select({ g: claims.groupId }).from(claims).where(eq(claims.answerId, id)).get()?.g ?? "";
    const other = t.db
      .select({ id: groupSources.id, text: snapshots.text })
      .from(groupSources)
      .innerJoin(snapshots, eq(snapshots.id, groupSources.snapshotId))
      .where(and(eq(groupSources.groupId, groupId), eq(groupSources.tier, "own"), eq(snapshots.status, "ok"), eq(groupSources.verdict, "nothing_relevant")))
      .get();
    if (!other?.text) throw new Error("no other own page");
    const line = other.text.split("\n").find((l) => l.length >= 20 && l.length <= 400);
    if (!line) throw new Error("no quotable line on the page");
    const start = other.text.indexOf(line);
    t.db.update(groupSources).set({ verdict: "supports" }).where(eq(groupSources.id, other.id)).run();
    t.db.insert(quotes).values({ groupSourceId: other.id, text: line, label: "supports", start, end: start + line.length, position: 0 }).run();
    expect((await detail(id)).claims?.[0]).toMatchObject({ status: "conflicting", needsUpdate: true });
  });

  it("compares the claim with the first of two deciding own pages, in list order", async () => {
    await runScenario(t.db, t.projectId);
    const id = answerId(PRICE_PROMPT, "openai");
    const groupId = t.db.select({ g: claims.groupId }).from(claims).where(eq(claims.answerId, id)).get()?.g ?? "";
    // A second own page now also contradicts the $8 claim, with its own verified quote and value.
    const other = t.db
      .select({ id: groupSources.id, text: snapshots.text })
      .from(groupSources)
      .innerJoin(snapshots, eq(snapshots.id, groupSources.snapshotId))
      .where(and(eq(groupSources.groupId, groupId), eq(groupSources.tier, "own"), eq(snapshots.status, "ok"), eq(groupSources.verdict, "nothing_relevant")))
      .get();
    if (!other?.text) throw new Error("no other own page");
    const line = other.text.split("\n").find((l) => l.length >= 20 && l.length <= 400);
    if (!line) throw new Error("no quotable line on the page");
    const start = other.text.indexOf(line);
    const value = line.slice(0, 12);
    t.db.update(groupSources).set({ verdict: "contradicts", sourceValue: value }).where(eq(groupSources.id, other.id)).run();
    t.db.insert(quotes).values({ groupSourceId: other.id, text: line, label: "contradicts", start, end: start + line.length, position: 0 }).run();
    expect((await detail(id)).claims?.[0]?.pageSays?.value).toMatch(/^\$10/);
    // Moved ahead of /pricing in the list, the other page decides first.
    t.db.update(groupSources).set({ position: -1 }).where(eq(groupSources.id, other.id)).run();
    expect((await detail(id)).claims?.[0]?.pageSays?.value).toBe(value);
  });

  it("returns the brand's positions in the answer text and its citations with their type", async () => {
    await runScenario(t.db, t.projectId);
    const d = await detail(answerId(PRICE_PROMPT, "anthropic"));
    expect(d.brandSpans.map((s) => d.plainText?.slice(s.start, s.end))).toEqual(["Linear"]);
    expect(d.citations.map((c) => [c.url, c.sourceType])).toEqual([
      ["https://linear.app/pricing", "own"],
      ["https://reviews.example/linear", "third_party"],
    ]);
    expect(d.claims?.[0]).toMatchObject({ status: "confirmed", pageSays: null });
  });

  it("says Inconclusive claims weren't stated on any checked page by giving no page", async () => {
    await runScenario(t.db, t.projectId);
    const d = await detail(answerId("Is Linear good for product roadmaps?", "anthropic"));
    expect(d.claims).toEqual([expect.objectContaining({ status: "inconclusive", pageSays: null })]);
  });

  it("names the competitors in an answer that doesn't mention the brand", async () => {
    await runScenario(t.db, t.projectId);
    const d = await detail(answerId(JIRA_PROMPT, "openai"));
    expect(d).toMatchObject({ mentionsBrand: false, competitorsNamed: ["Jira", "Monday"], claims: [] });
  });

  it("returns a failed answer's error type and retries without text", async () => {
    await runScenario(t.db, t.projectId);
    const d = await detail(answerId(SOC2_PROMPT, "openai"));
    expect(d).toMatchObject({ status: "failed", errorType: "client", plainText: null, retries: 0 });
  });

  it("never sends the provider's own error message to the browser", async () => {
    await runScenario(t.db, t.projectId);
    const id = answerId(SOC2_PROMPT, "openai");
    t.db.update(answers).set({ errorMessage: "Incorrect API key provided: sk-proj-abc...wxyz" }).where(eq(answers.id, id)).run();
    expect(JSON.stringify(await (await get(id)).json())).not.toContain("sk-proj");
  });

  it("says when claims couldn't be extracted from the answer", async () => {
    await runScenario(t.db, t.projectId);
    const id = answerId(PRICE_PROMPT, "anthropic");
    t.db.update(answers).set({ extractError: "invalid_response" }).where(eq(answers.id, id)).run();
    expect(await detail(id)).toMatchObject({ extractFailed: true });
  });

  it("derives a claim's status from quotes that still verify, not the stored outcome", async () => {
    await runScenario(t.db, t.projectId);
    const id = answerId(PRICE_PROMPT, "openai");
    const groupId = t.db.select({ g: claims.groupId }).from(claims).where(eq(claims.answerId, id)).get()?.g ?? "";
    const sourceIds = t.db.select({ id: groupSources.id }).from(groupSources).where(eq(groupSources.groupId, groupId)).all().map((r) => r.id);
    for (const sid of sourceIds) t.db.update(quotes).set({ start: 0 }).where(eq(quotes.groupSourceId, sid)).run();
    expect(t.db.select({ o: claimGroups.outcome }).from(claimGroups).where(eq(claimGroups.id, groupId)).get()?.o).toBe("conflicting");
    expect((await detail(id)).claims?.[0]).toMatchObject({ status: "inconclusive", pageSays: null });
  });

  it("shows the prompt as asked and flags that it was edited since", async () => {
    await runScenario(t.db, t.projectId);
    const id = answerId(PRICE_PROMPT, "anthropic");
    t.db.update(prompts).set({ text: "What does Linear cost per seat?" }).where(eq(prompts.text, PRICE_PROMPT)).run();
    expect(await detail(id)).toMatchObject({ promptText: PRICE_PROMPT, promptEdited: true });
  });

  it("hides a claim whose span runs past the answer text", async () => {
    await runScenario(t.db, t.projectId);
    const id = answerId(PRICE_PROMPT, "anthropic");
    t.db.update(claims).set({ spanStart: 5, spanEnd: 10_000 }).where(eq(claims.answerId, id)).run();
    expect((await detail(id)).claims).toEqual([]);
  });

  it("returns no claims for an answer whose run hasn't finished", async () => {
    const runId = await runScenario(t.db, t.projectId);
    t.db.update(runs).set({ status: "running" }).where(eq(runs.id, runId)).run();
    expect((await detail(answerId(PRICE_PROMPT, "openai"))).claims).toBeNull();
    t.db.update(runs).set({ status: "succeeded", finishedAt: NOW }).where(eq(runs.id, runId)).run();
  });
});
