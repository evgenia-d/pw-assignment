import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { overviewResponseSchema } from "@/contract/overview";
import type { Db } from "@/server/db/client";
import { getClaims } from "@/server/read/claims";
import { projects, prompts, runs, usage } from "@/server/db/schema";
import { getProjectHeader } from "@/server/projects/projects";
import { deletePrompt } from "@/server/projects/prompts";
import { startRecheck } from "@/server/runs/recheck";
import { startRun } from "@/server/runs/runner";
import { waitForRun } from "@/server/runs/registry";
import { type TestDb, answer, fakeProvider, httpError, seededTestDb, testContext } from "@/server/testing/helpers";
import { PRICE_PROMPT, runScenario } from "@/server/testing/scenario";
import { GET } from "./route";

const g = globalThis as typeof globalThis & { __promptwatchDb?: Db };
let t: TestDb;
beforeEach(() => {
  t = seededTestDb();
  g.__promptwatchDb = t.db;
});
afterEach(() => {
  delete g.__promptwatchDb;
  t.close();
});

const get = async (id = t.projectId) => GET(new Request("http://localhost/x"), { params: Promise.resolve({ id }) });
const overview = async () => overviewResponseSchema.parse(await (await get()).json());

/** Claude names Linear everywhere (and Jira on Jira prompts); GPT fails every call. */
async function runOnce() {
  const ctx = testContext(t.db, [
    fakeProvider("anthropic", (p) => answer(p.includes("Jira") ? "Linear or Jira." : "Linear.")),
    fakeProvider("openai", () => httpError(400)),
  ]);
  const started = startRun(ctx, t.projectId);
  if (!started.ok) throw new Error(started.code);
  await waitForRun(started.runId);
  return started.runId;
}

describe("GET /api/projects/:id/overview", () => {
  it("returns 404 for an unknown project", async () => {
    expect((await get("nope")).status).toBe(404);
  });

  it("returns no run and no visibility before the first run", async () => {
    expect(await overview()).toEqual({ brand: { name: "Linear", domain: "linear.app" }, run: null, visibility: null, accuracy: null });
  });

  it("returns both visibility sets for the latest succeeded run", async () => {
    const runId = await runOnce();
    const body = await overview();
    expect(body.run?.id).toBe(runId);
    const v = body.visibility;
    if (!v) throw new Error("no visibility");
    expect(v.providers.map((p) => p.provider)).toEqual(["anthropic", "openai"]);
    // The seed's 8 prompts: 5 name Linear.
    expect(v.promptsNamingBrand).toEqual({ named: 5, total: 8 });

    const jiraId = v.entities.find((e) => e.name === "Jira")?.id;
    const jira = v.sets.all.rows.find((r) => r.entityId === jiraId);
    expect(jira?.allModels).toEqual({ mentioned: 2, total: 8 });
    // GPT failed everything: an empty share ("—"), not 0/8.
    expect(jira?.byProvider.find((c) => c.provider === "openai")?.share).toEqual({ mentioned: 0, total: 0 });
    // Both Jira prompts name Jira, so unprompted Jira visibility counts the other 6.
    expect(v.sets.unprompted.rows.find((r) => r.entityId === jiraId)?.allModels).toEqual({ mentioned: 0, total: 6 });
    expect(v.sets.all.rows[0]?.entityId).toBe(v.brandId);
    expect(v.sets.all.brandMissing).toBe(0);
  });
});

describe("GET /api/projects/:id/overview accuracy", () => {
  it("has no score when nothing was checked", async () => {
    await runOnce();
    const acc = (await overview()).accuracy;
    expect(acc?.overall).toEqual({ confirmed: 0, confirmedThirdPartyOnly: 0, conflicting: 0, inconclusive: 0, checked: 0, score: null });
    expect(acc?.worthALook.conflicting.facts).toBe(0);
  });

  it("scores claim mentions overall and per model from the outcomes Claims shows", async () => {
    await runScenario(t.db, t.projectId);
    const acc = (await overview()).accuracy;
    if (!acc) throw new Error("no accuracy");
    // Claude: $10 (Confirmed) + 7 × free plan (Inconclusive). GPT: $8 (Conflicting, one group for both
    // sentences) + 5 × free plan; it skipped Linear on the Jira prompt and failed on SOC 2.
    expect(acc.byProvider.map((p) => [p.provider, p.accuracy.confirmed, p.accuracy.checked])).toEqual([
      ["anthropic", 1, 8],
      ["openai", 0, 6],
    ]);
    expect(acc.overall).toMatchObject({ confirmed: 1, conflicting: 1, inconclusive: 12, checked: 14 });
    expect(acc.overall.score).toBeCloseTo(1 / 14);
  });

  it("says which facts are worth a look, and that linear.app decided the conflict", async () => {
    await runScenario(t.db, t.projectId);
    const look = (await overview()).accuracy?.worthALook;
    expect(look).toEqual({
      conflicting: { facts: 1, answers: 1, prompts: 1, allDecidedByOwnSite: true },
      inconclusive: { facts: 1, answers: 12 },
      needsUpdate: 0,
      couldntCheck: 0,
    });
  });

  it("splits the run's cost by stage from the usage log", async () => {
    await runScenario(t.db, t.projectId);
    const cost = (await overview()).accuracy?.cost;
    if (!cost) throw new Error("no cost");
    expect(cost.answersReused).toBe(false);
    expect(cost.groupsChecked).toBe(3);
    const stages = [cost.answer, cost.extract, cost.group, cost.judge];
    expect(stages.every((c) => c !== null && c > 0)).toBe(true);
    expect(cost.total).toBe(stages.reduce<number>((a, c) => a + (c ?? 0), 0));
    expect(cost.perGroupChecked).toBe(Math.round(((cost.extract ?? 0) + (cost.group ?? 0) + (cost.judge ?? 0)) / 3));
  });

  it("divides the fact-check cost only by claims the judge was asked about (a claim with no readable page costs nothing)", async () => {
    await runScenario(t.db, t.projectId);
    const judged = t.db.select({ groupId: usage.groupId }).from(usage).where(eq(usage.step, "judge")).all();
    const skipped = judged[0]?.groupId;
    if (!skipped) throw new Error("no judge call");
    t.db.delete(usage).where(and(eq(usage.step, "judge"), eq(usage.groupId, skipped))).run();
    expect((await overview()).accuracy?.cost.groupsChecked).toBe(2);
  });

  it("marks a Re-check's answer cost as reused", async () => {
    await runScenario(t.db, t.projectId);
    const { scenarioContext } = await import("@/server/testing/scenario");
    const started = startRecheck(scenarioContext(t.db), t.projectId);
    if (!started.ok) throw new Error(started.code);
    await waitForRun(started.runId);
    const cost = (await overview()).accuracy?.cost;
    expect(cost?.answersReused).toBe(true);
    expect(cost?.answer).toBe(0);
  });
});

describe("project header", () => {
  it("is stale when settings changed after the shown run started, not before", async () => {
    await runOnce();
    expect(getProjectHeader(t.db, t.projectId)?.stale).toBe(false);
    t.db.update(projects).set({ configChangedAt: "2026-12-06T00:00:00.000Z" }).where(eq(projects.id, t.projectId)).run();
    expect(getProjectHeader(t.db, t.projectId)?.stale).toBe(true);
  });

  it("is not stale while a run is active", async () => {
    await runOnce();
    t.db.update(projects).set({ configChangedAt: "2026-12-06T00:00:00.000Z" }).where(eq(projects.id, t.projectId)).run();
    t.db.insert(runs).values({ projectId: t.projectId, trigger: "run", status: "running", modelConfig: "{}", createdAt: "2026-12-06T01:00:00.000Z" }).run();
    expect(getProjectHeader(t.db, t.projectId)?.stale).toBe(false);
  });

  it("stays stale after a Re-check: its answers were asked before the change", async () => {
    await runOnce();
    t.db.update(projects).set({ configChangedAt: "2026-12-06T00:00:00.000Z" }).where(eq(projects.id, t.projectId)).run();
    const later = testContext(t.db, [fakeProvider("anthropic", () => answer("Linear."))], { now: () => "2026-12-06T01:00:00.000Z" });
    const recheck = startRecheck(later, t.projectId);
    if (!recheck.ok) throw new Error(recheck.code);
    await waitForRun(recheck.runId);
    expect(getProjectHeader(t.db, t.projectId)?.shownRun?.id).toBe(recheck.runId);
    expect(getProjectHeader(t.db, t.projectId)?.stale).toBe(true);
  });

  it("stays stale while a Re-check is active (it won't pick the changes up)", async () => {
    await runOnce();
    t.db.update(projects).set({ configChangedAt: "2026-12-06T00:00:00.000Z" }).where(eq(projects.id, t.projectId)).run();
    t.db.insert(runs).values({ projectId: t.projectId, trigger: "recheck", status: "running", modelConfig: "{}", createdAt: "2026-12-06T01:00:00.000Z" }).run();
    expect(getProjectHeader(t.db, t.projectId)?.stale).toBe(true);
  });

  it("counts the shown run's successful and total answers", async () => {
    await runOnce();
    expect(getProjectHeader(t.db, t.projectId)?.shownRun).toMatchObject({ succeeded: 8, total: 16 });
  });

  it("counts the shown run's claims as the Claims tab lists them", async () => {
    await runScenario(t.db, t.projectId);
    expect(getProjectHeader(t.db, t.projectId)?.shownRun?.claimCount).toBe(getClaims(t.db, t.projectId)?.groups.length);
  });

  it("stops counting the claims of a deleted prompt", async () => {
    await runScenario(t.db, t.projectId);
    const price = t.db.select({ id: prompts.id }).from(prompts).where(eq(prompts.text, PRICE_PROMPT)).get();
    if (!price) throw new Error("no price prompt");
    deletePrompt(t.db, price.id, "2026-12-08T00:00:00.000Z");
    const listed = getClaims(t.db, t.projectId)?.groups.length;
    expect(listed).toBeLessThan(3);
    expect(getProjectHeader(t.db, t.projectId)?.shownRun?.claimCount).toBe(listed);
  });

  it("names a failed first run and its reason, with no run to show", () => {
    t.db.insert(runs).values({ projectId: t.projectId, trigger: "run", status: "failed", errorMessage: "No provider returned an answer", modelConfig: "{}", createdAt: "2026-12-06T01:00:00.000Z", finishedAt: "2026-12-06T01:01:00.000Z" }).run();
    const header = getProjectHeader(t.db, t.projectId);
    expect(header?.shownRun).toBeNull();
    expect(header?.laterFailedRun).toMatchObject({ status: "failed", errorMessage: "No provider returned an answer" });
  });
});
