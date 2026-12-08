import { and, asc, eq, inArray } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { answers, citations, claimGroups, claims, entities, mentions, runs, usage } from "@/server/db/schema";
import { groupByValue, judgeBasicPrice, lineClaims } from "@/server/testing/check-fakes";
import { NOW, type TestDb, answer, fakeCheckLlm, fakeProvider, httpError, seededTestDb, stepOf, testContext } from "@/server/testing/helpers";
import { updateSettingsRequestSchema } from "@/contract/project";
import { RECHECK_SKIPPED_STAGES } from "@/domain/runs";
import { getSettings, updateSettings } from "@/server/projects/settings";
import { startRecheck } from "./recheck";
import { waitForRun } from "./registry";
import { startRun } from "./runner";

let t: TestDb;
beforeEach(() => {
  t = seededTestDb();
});
afterEach(() => {
  t.close();
});

const PRICE_PROMPT = "How much does Linear cost per user?";

function setup() {
  const anthropic = fakeProvider("anthropic", (prompt) =>
    prompt === PRICE_PROMPT ? answer("Linear Basic costs $10 per user per month.", ["https://linear.app/pricing", "https://reviews.example/linear"]) : answer("Linear has a free plan."),
  );
  // OpenAI fails on every prompt but the price one: failed answers are copied as failed (cells stay Failed).
  const openai = fakeProvider("openai", (prompt) => (prompt === PRICE_PROMPT ? answer("Linear Basic costs $8 per user per month.") : httpError(400)));
  const checkLlm = fakeCheckLlm((request) => {
    const step = stepOf(request);
    return step === "extract" ? lineClaims(request) : step === "group" ? groupByValue(request) : judgeBasicPrice(request);
  });
  const ctx = testContext(t.db, [anthropic, openai], { checkLlm });
  return { ctx, anthropic, openai, checkLlm };
}

async function runOnce(ctx: ReturnType<typeof setup>["ctx"]) {
  const started = startRun(ctx, t.projectId);
  if (!started.ok) throw new Error(started.code);
  await waitForRun(started.runId);
  return started.runId;
}

async function recheck(ctx: ReturnType<typeof setup>["ctx"]) {
  const started = startRecheck(ctx, t.projectId);
  if (!started.ok) throw new Error(started.code);
  await waitForRun(started.runId);
  return started.runId;
}

/** Adds another name for the brand through Settings, which clears its mention counts in every run. */
function renameBrand() {
  const s = getSettings(t.db, t.projectId);
  if (!s) throw new Error("no project");
  const { name, websiteUrl, competitors, evidenceUrls } = s;
  const saved = updateSettings(t.db, t.projectId, updateSettingsRequestSchema.parse({ name, websiteUrl, otherNames: ["Linear App"], competitors, evidenceUrls }), NOW);
  if (!saved.ok) throw new Error(saved.code);
  const brand = t.db.select({ id: entities.id }).from(entities).where(and(eq(entities.projectId, t.projectId), eq(entities.kind, "brand"))).get();
  if (!brand) throw new Error("no brand");
  expect(t.db.select().from(mentions).where(eq(mentions.entityId, brand.id)).all()).toHaveLength(0);
  return brand;
}

const answersOf = (runId: string) => t.db.select().from(answers).where(eq(answers.runId, runId)).orderBy(asc(answers.promptId), asc(answers.provider)).all();

describe("startRecheck", () => {
  it("never calls the answer providers", async () => {
    const { ctx, anthropic, openai } = setup();
    await runOnce(ctx);
    const calls = anthropic.calls.length + openai.calls.length;
    await recheck(ctx);
    expect(anthropic.calls.length + openai.calls.length).toBe(calls);
  });

  it("copies every answer of the latest run, failed ones included, each pointing at the answer it copies", async () => {
    const { ctx } = setup();
    const sourceRunId = await runOnce(ctx);
    const runId = await recheck(ctx);
    const source = answersOf(sourceRunId);
    const copies = answersOf(runId);
    expect(copies).toHaveLength(source.length);
    expect(copies.map((a) => a.copiedFromAnswerId)).toEqual(source.map((a) => a.id));
    for (const [i, copy] of copies.entries()) {
      expect(copy).toMatchObject({ status: source[i]?.status, text: source[i]?.text, plainText: source[i]?.plainText, promptText: source[i]?.promptText, provider: source[i]?.provider, modelId: source[i]?.modelId });
    }
  });

  it("keeps a failed answer failed, with its error, and extracts nothing from it", async () => {
    const { ctx } = setup();
    await runOnce(ctx);
    const runId = await recheck(ctx);
    const failed = answersOf(runId).filter((a) => a.status === "failed");
    expect(failed.length).toBeGreaterThan(0);
    expect(failed.every((a) => a.provider === "openai" && a.errorType === "client" && a.text === null)).toBe(true);
    const claimed = t.db.select({ answerId: claims.answerId }).from(claims).where(inArray(claims.answerId, failed.map((a) => a.id))).all();
    expect(claimed).toHaveLength(0);
  });

  it("copies each answer's citations", async () => {
    const { ctx } = setup();
    const sourceRunId = await runOnce(ctx);
    const runId = await recheck(ctx);
    const citationsOf = (id: string) => {
      const ids = answersOf(id).filter((a) => a.status === "succeeded").map((a) => a.id);
      return t.db.select({ url: citations.normalizedUrl, sourceType: citations.sourceType, position: citations.position }).from(citations).where(inArray(citations.answerId, ids)).orderBy(asc(citations.url)).all();
    };
    const copied = citationsOf(runId);
    expect(copied).toEqual(citationsOf(sourceRunId));
    expect(copied.length).toBeGreaterThan(0);
  });

  it("tags each copied citation with the current domains (a site added as a competitor since counts as one)", async () => {
    const { ctx } = setup();
    await runOnce(ctx);
    const s = getSettings(t.db, t.projectId);
    if (!s) throw new Error("no project");
    const { name, websiteUrl, otherNames, competitors, evidenceUrls } = s;
    const withReviews = [...competitors, { name: "Reviews", domain: "reviews.example", otherNames: [] }];
    const saved = updateSettings(t.db, t.projectId, updateSettingsRequestSchema.parse({ name, websiteUrl, otherNames, competitors: withReviews, evidenceUrls }), NOW);
    if (!saved.ok) throw new Error(saved.code);
    const runId = await recheck(ctx);
    const ids = answersOf(runId).map((a) => a.id);
    const review = t.db.select({ sourceType: citations.sourceType }).from(citations).where(and(inArray(citations.answerId, ids), eq(citations.normalizedUrl, "https://reviews.example/linear"))).all();
    expect(review.length).toBeGreaterThan(0);
    expect(review.every((c) => c.sourceType === "competitor")).toBe(true);
  });

  it("recounts mentions with the current names instead of copying them", async () => {
    const { ctx } = setup();
    await runOnce(ctx);
    const brand = renameBrand();
    const runId = await recheck(ctx);
    const ids = answersOf(runId).filter((a) => a.status === "succeeded").map((a) => a.id);
    const counts = t.db.select({ count: mentions.count }).from(mentions).where(and(inArray(mentions.answerId, ids), eq(mentions.entityId, brand.id))).all();
    expect(counts).toHaveLength(ids.length);
    expect(counts.every((c) => c.count > 0)).toBe(true);
  });

  it("skips only the answers stage: extraction reads the mention rows the mentions stage writes", () => {
    expect(RECHECK_SKIPPED_STAGES).toEqual(["answers"]);
  });

  it("still extracts claims after the brand's names changed", async () => {
    const { ctx } = setup();
    await runOnce(ctx);
    renameBrand();
    const runId = await recheck(ctx);
    const ids = answersOf(runId).map((a) => a.id);
    expect(t.db.select().from(claims).where(inArray(claims.answerId, ids)).all().length).toBeGreaterThan(0);
  });

  it("re-runs extraction, grouping, evidence, judging and outcomes on the copies", async () => {
    const { ctx } = setup();
    await runOnce(ctx);
    const runId = await recheck(ctx);
    expect(t.db.select().from(runs).where(eq(runs.id, runId)).get()).toMatchObject({ trigger: "recheck", status: "succeeded", stage: "outcomes" });
    const groups = t.db.select().from(claimGroups).where(eq(claimGroups.runId, runId)).all();
    expect(groups.find((g) => g.canonicalText.includes("$8"))?.outcome).toBe("conflicting");
    const steps = new Set(t.db.select({ step: usage.step }).from(usage).where(eq(usage.runId, runId)).all().map((r) => r.step));
    expect([...steps].sort()).toEqual(["extract", "group", "judge"]);
  });

  it("copies from the latest succeeded run, skipping a newer failed one", async () => {
    const { ctx } = setup();
    const sourceRunId = await runOnce(ctx);
    t.db.insert(runs).values({ projectId: t.projectId, trigger: "run", status: "failed", modelConfig: "{}", createdAt: "2099-01-01T00:00:00.000Z" }).run();
    const runId = await recheck(ctx);
    const sourceIds = new Set(answersOf(sourceRunId).map((a) => a.id));
    expect(answersOf(runId).every((a) => a.copiedFromAnswerId !== null && sourceIds.has(a.copiedFromAnswerId))).toBe(true);
  });

  it("refuses with 400 no_run when the project has no finished run", () => {
    const { ctx } = setup();
    expect(startRecheck(ctx, t.projectId)).toMatchObject({ ok: false, status: 400, code: "no_run" });
    expect(t.db.select().from(runs).all()).toEqual([]);
  });

  it("refuses with 404 for an unknown project", () => {
    expect(startRecheck(setup().ctx, "unknown")).toMatchObject({ ok: false, status: 404, code: "not_found" });
  });

  it("refuses with 409 while a run is active (same lock as Run now)", async () => {
    const { ctx } = setup();
    await runOnce(ctx);
    const active = startRun(ctx, t.projectId);
    expect(startRecheck(ctx, t.projectId)).toMatchObject({ ok: false, status: 409, code: "run_active" });
    if (active.ok) await waitForRun(active.runId);
  });

  it("refuses with 400 not_configured without the Anthropic key", async () => {
    const { ctx } = setup();
    await runOnce(ctx);
    const withoutAnthropic = { ...ctx, providers: ctx.providers.filter((p) => p.provider !== "anthropic") };
    expect(startRecheck(withoutAnthropic, t.projectId)).toMatchObject({ ok: false, status: 400, code: "not_configured" });
  });

  it("starts the copied answers already finished, so no cell looks queued", async () => {
    const { ctx } = setup();
    await runOnce(ctx);
    const started = startRecheck(ctx, t.projectId);
    if (!started.ok) throw new Error(started.code);
    const statuses = t.db.select({ status: answers.status }).from(answers).where(and(eq(answers.runId, started.runId))).all();
    expect(statuses.every((s) => s.status === "succeeded" || s.status === "failed")).toBe(true);
    await waitForRun(started.runId);
  });
});

describe("the Re-check run's model config", () => {
  it("records the copied answers' models and the run it re-checks", async () => {
    const { ctx } = setup();
    const sourceRunId = await runOnce(ctx);
    const runId = await recheck(ctx);
    const config = JSON.parse(t.db.select().from(runs).where(eq(runs.id, runId)).get()?.modelConfig ?? "{}") as Record<string, unknown>;
    expect(config).toMatchObject({
      recheckOf: sourceRunId,
      answerModels: [
        { provider: "anthropic", modelId: "claude-haiku-5-5" },
        { provider: "openai", modelId: "gpt-6-luna" },
      ],
      judge: { modelId: "claude-opus-5-5" },
    });
    expect(config).not.toHaveProperty("answers");
  });

  it("keeps a provider that failed on every prompt among the answer models (its column stays, like Run now)", async () => {
    const anthropic = fakeProvider("anthropic", () => answer("Linear has a free plan."));
    const openai = fakeProvider("openai", () => httpError(400));
    const checkLlm = fakeCheckLlm((request) => {
      const step = stepOf(request);
      return step === "extract" ? lineClaims(request) : step === "group" ? groupByValue(request) : judgeBasicPrice(request);
    });
    const ctx = testContext(t.db, [anthropic, openai], { checkLlm });
    await runOnce(ctx);
    const runId = await recheck(ctx);
    const config = JSON.parse(t.db.select().from(runs).where(eq(runs.id, runId)).get()?.modelConfig ?? "{}") as { answerModels?: { provider: string }[] };
    expect(config.answerModels?.map((m) => m.provider)).toEqual(["anthropic", "openai"]);
  });
});
