import { readFileSync } from "node:fs";
import { and, asc, eq, inArray } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAX_CITED_JUDGE_CHARS } from "@/domain/evidence";
import { decidedBy, needsUpdate } from "@/domain/verdicts";
import { claimGroups, groupSources, quotes, runs, snapshots, usage } from "@/server/db/schema";
import type { CheckRequest } from "@/server/llm/check-model";
import type { RunStatusResponse } from "@/contract/run";
import { waitForRun } from "@/server/runs/registry";
import { getRunStatus } from "@/server/runs/status";
import { NEXT_STAGE, type PipelineStage } from "@/server/runs/context";
import { checkProgress } from "@/server/runs/progress";
import { DEFAULT_STAGES } from "@/server/pipeline";
import { startRun } from "@/server/runs/runner";
import { claimIn, groupByValue, judgeBasicPrice, lineClaims, pagesIn } from "@/server/testing/check-fakes";
import { type FakeResponse, linearRoutes, testPageFetcher } from "@/server/testing/fetch-fakes";
import { type TestDb, answer, fakeCheckLlm, httpError, fakeProvider, seededTestDb, stepOf, testContext } from "@/server/testing/helpers";
import { judgeStage } from "./judge";
import { outcomesStage } from "./outcomes";

let t: TestDb;
beforeEach(() => {
  t = seededTestDb();
});
afterEach(() => {
  t.close();
});

const PRICE_PROMPT = "How much does Linear cost per user?";
const INJECTED = "https://injected.example/linear-review";
const METADATA = "http://169.254.169.254/latest/meta-data";

const ROUTES: Record<string, FakeResponse> = linearRoutes({
  "https://injected.example/robots.txt": { status: 404 },
  [INJECTED]: { body: readFileSync("src/server/pipeline/testdata/injected-page.html", "utf8") },
});

/** Anthropic says $10 (citing the injected page and a private address); OpenAI says $8. Other prompts: the free plan. */
const providers = () => [
  fakeProvider("anthropic", (prompt) =>
    prompt === PRICE_PROMPT ? answer("Linear Basic costs $10 per user per month.", [INJECTED, METADATA]) : answer("Linear has a free plan."),
  ),
  fakeProvider("openai", (prompt) => (prompt === PRICE_PROMPT ? answer("Linear Basic costs $8 per user per month.") : answer("Linear has a free plan."))),
];

type JudgeReply = (request: CheckRequest, call: number) => unknown;

async function run(judge: JudgeReply = judgeBasicPrice, routes: Record<string, FakeResponse> = ROUTES) {
  const { fetcher } = testPageFetcher(routes);
  const checkLlm = fakeCheckLlm((request, call) => {
    const step = stepOf(request);
    if (step === "extract") return lineClaims(request);
    if (step === "group") return groupByValue(request);
    return judge(request, call);
  });
  const ctx = testContext(t.db, providers(), { checkLlm, openPageFetcher: () => fetcher });
  const started = startRun(ctx, t.projectId);
  if (!started.ok) throw new Error(started.code);
  await waitForRun(started.runId);
  const judgeRequests = checkLlm.requests.filter((r) => stepOf(r) === "judge");
  return { ctx, runId: started.runId, judgeRequests };
}

function groupOf(runId: string, value: string) {
  const group = t.db.select().from(claimGroups).where(eq(claimGroups.runId, runId)).all().find((g) => g.canonicalText.includes(value));
  if (!group) throw new Error(`no group for ${value}`);
  return group;
}

function sourcesOf(groupId: string) {
  return t.db
    .select({ id: groupSources.id, tier: groupSources.tier, verdict: groupSources.verdict, sourceValue: groupSources.sourceValue, url: snapshots.normalizedUrl, status: snapshots.status })
    .from(groupSources)
    .innerJoin(snapshots, eq(snapshots.id, groupSources.snapshotId))
    .where(eq(groupSources.groupId, groupId))
    .orderBy(asc(groupSources.position))
    .all();
}

function quotesOf(groupId: string) {
  const ids = sourcesOf(groupId).map((s) => s.id);
  return t.db
    .select({ text: quotes.text, label: quotes.label, start: quotes.start, end: quotes.end, pageText: snapshots.text, url: snapshots.normalizedUrl })
    .from(quotes)
    .innerJoin(groupSources, eq(groupSources.id, quotes.groupSourceId))
    .innerJoin(snapshots, eq(snapshots.id, groupSources.snapshotId))
    .where(inArray(quotes.groupSourceId, ids))
    .all();
}

const isRetry = (request: CheckRequest) => request.prompt.includes("<failed_quotes>");

describe("judge and outcomes stages", () => {
  it("gives the judge only the first 15,000 characters of a cited third-party page, and own pages whole", async () => {
    const filler = "<p>Plans, seats and billing details for software teams vary by vendor and by team size.</p>".repeat(400);
    const routes = { ...ROUTES, [INJECTED]: { body: `<html><body><main>${filler}<p>LATE-MARKER Linear Basic costs $12 per user.</p></main></body></html>` } };
    const { judgeRequests } = await run(judgeBasicPrice, routes);
    const pages = judgeRequests.flatMap(pagesIn);
    const cited = pages.filter((p) => p.url.includes("injected.example"));
    expect(cited.length).toBeGreaterThan(0);
    for (const p of cited) {
      expect(p.text.length).toBeLessThanOrEqual(MAX_CITED_JUDGE_CHARS);
      expect(p.text).not.toContain("LATE-MARKER");
    }
    expect(pages.some((p) => p.url.includes("linear.app") && p.text.length > 0)).toBe(true);
  });

  it("confirms the true price and conflicts the wrong one from /pricing, and the run succeeds", async () => {
    const { runId } = await run();
    expect(t.db.select().from(runs).where(eq(runs.id, runId)).get()).toMatchObject({ status: "succeeded", stage: "outcomes" });

    const ten = groupOf(runId, "$10");
    expect(ten).toMatchObject({ checkStatus: "checked", outcome: "confirmed", needsUpdate: false, thirdPartyOnly: false });
    const eight = groupOf(runId, "$8");
    expect(eight).toMatchObject({ checkStatus: "checked", outcome: "conflicting" });
    const decisive = decidedBy(sourcesOf(eight.id), "conflicting");
    expect(decisive.map((s) => s.url)).toEqual(["https://linear.app/pricing"]);
    expect(decisive[0]?.sourceValue).toBe("$10 per user/month");
  });

  it("stores only quotes that are the page's own text at their offsets", async () => {
    const { runId } = await run();
    const stored = quotesOf(groupOf(runId, "$8").id);
    expect(stored.length).toBeGreaterThan(0);
    for (const q of stored) expect(q.pageText?.slice(q.start, q.end)).toBe(q.text);
  });

  it("is Inconclusive when no page speaks to the claim", async () => {
    const { runId } = await run();
    expect(groupOf(runId, "available")).toMatchObject({ checkStatus: "checked", outcome: "inconclusive" });
  });

  it("sends the own pages as one cached bundle, identical for every group, and each group's cited pages after it", async () => {
    const { judgeRequests } = await run();
    expect(judgeRequests.length).toBe(3);
    const bundles = new Set(judgeRequests.map((r) => r.cachedPrompt));
    expect(bundles.size).toBe(1);
    expect(pagesIn({ ...judgeRequests[0], prompt: "" } as CheckRequest).map((p) => p.url)).toContain("https://linear.app/pricing");
    const tenRequest = judgeRequests.find((r) => claimIn(r).includes("$10"));
    expect(tenRequest?.prompt).toContain(`url="${INJECTED}"`);
    expect(tenRequest?.cachedPrompt).not.toContain(INJECTED);
  });

  it("sends the claim, not the answer it came from", async () => {
    const { judgeRequests } = await run();
    for (const r of judgeRequests) expect(r.prompt).not.toContain("<answer>");
  });

  it("never sends an unavailable page to the judge and gives it no verdict", async () => {
    const { runId, judgeRequests } = await run();
    const ten = groupOf(runId, "$10");
    const metadata = sourcesOf(ten.id).find((s) => s.url === METADATA);
    expect(metadata).toMatchObject({ status: "unavailable", verdict: null });
    for (const r of judgeRequests) expect(`${r.cachedPrompt ?? ""}${r.prompt}`).not.toContain("169.254.169.254");
  });

  it("gives every readable page a verdict, Nothing relevant when the judge says nothing about it", async () => {
    const { runId } = await run();
    const verdicts = sourcesOf(groupOf(runId, "$10").id).filter((s) => s.status === "ok").map((s) => s.verdict);
    expect(verdicts).toContain("supports");
    expect(verdicts.every((v) => v !== null)).toBe(true);
    expect(verdicts.filter((v) => v === "nothing_relevant").length).toBe(verdicts.length - 1);
  });

  it("flags Needs update when one own page supports the claim and another contradicts it", async () => {
    // The billing docs (hand-scripted here) quote a different Basic price than /pricing.
    const disagreeing: JudgeReply = (request) => {
      const out = judgeBasicPrice(request);
      const docs = pagesIn(request).find((p) => p.url === "https://linear.app/docs/billing-and-plans");
      if (!claimIn(request).includes("$10") || !docs) return out;
      const line = docs.text.split("\n").find((l) => l.length >= 20 && l.length <= 400) ?? "";
      return { sources: [...out.sources, { sourceId: docs.id, quotes: [{ text: line, label: "contradicts" }], sourceValue: null, rationale: "Differs." }] };
    };
    const { runId } = await run(disagreeing);
    const ten = groupOf(runId, "$10");
    expect(ten).toMatchObject({ outcome: "conflicting", needsUpdate: true });
    expect(needsUpdate(sourcesOf(ten.id)).map((s) => s.url)).toEqual(["https://linear.app/pricing", "https://linear.app/docs/billing-and-plans"]);
  });

  it("writes a judge usage row per call, tied to its group", async () => {
    const { runId } = await run();
    const rows = t.db.select().from(usage).where(and(eq(usage.runId, runId), eq(usage.step, "judge"))).all();
    expect(rows).toHaveLength(3);
    for (const r of rows) expect(r).toMatchObject({ modelId: "claude-opus-5-5", ok: true });
    expect(new Set(rows.map((r) => r.groupId)).size).toBe(3);
  });
});

describe("claim-check progress", () => {
  it("reports how many claim groups are checked while judging", async () => {
    const seen: (RunStatusResponse["groups"] | undefined)[] = [];
    await run((request) => {
      const running = t.db.select({ id: runs.id }).from(runs).where(eq(runs.status, "running")).get();
      seen.push(running ? getRunStatus(t.db, running.id)?.groups : undefined);
      return judgeBasicPrice(request);
    });
    expect(seen).toHaveLength(3);
    expect(seen[0]).toEqual({ done: 0, total: 3 });
    expect(seen.slice(1).every((g) => g !== null && g !== undefined && g.total === 3 && g.done >= 1)).toBe(true);
  });

  it("drops the count once the run ends", async () => {
    const { runId } = await run(judgeBasicPrice);
    expect(getRunStatus(t.db, runId)?.groups).toBeNull();
    // The entry itself is gone, not just hidden by the run's status.
    expect(checkProgress(runId)).toBeNull();
  });

  it("shows no count once the run has moved past judging, even while the count is still kept", async () => {
    let shown: RunStatusResponse["groups"] | undefined;
    let kept: ReturnType<typeof checkProgress> = null;
    const probe: PipelineStage = {
      name: "outcomes",
      run: (_ctx, runId) => {
        kept = checkProgress(runId);
        shown = getRunStatus(t.db, runId)?.groups;
        return Promise.resolve(NEXT_STAGE);
      },
    };
    const { fetcher } = testPageFetcher(ROUTES);
    const checkLlm = fakeCheckLlm((request) => (stepOf(request) === "extract" ? lineClaims(request) : stepOf(request) === "group" ? groupByValue(request) : judgeBasicPrice(request)));
    const ctx = testContext(t.db, providers(), { checkLlm, openPageFetcher: () => fetcher, stages: [...DEFAULT_STAGES.filter((s) => s.name !== "outcomes"), probe] });
    const started = startRun(ctx, t.projectId);
    if (!started.ok) throw new Error(started.code);
    await waitForRun(started.runId);
    expect(kept).not.toBeNull();
    expect(shown).toBeNull();
  });

  it("counts every judged group by the end of the stage", async () => {
    let atEnd: ReturnType<typeof checkProgress> = null;
    const probe: PipelineStage = {
      name: "outcomes",
      run: (_ctx, runId) => {
        atEnd = checkProgress(runId);
        return Promise.resolve(NEXT_STAGE);
      },
    };
    const { fetcher } = testPageFetcher(ROUTES);
    const checkLlm = fakeCheckLlm((request) => (stepOf(request) === "extract" ? lineClaims(request) : stepOf(request) === "group" ? groupByValue(request) : judgeBasicPrice(request)));
    const ctx = testContext(t.db, providers(), { checkLlm, openPageFetcher: () => fetcher, stages: [...DEFAULT_STAGES.filter((s) => s.name !== "outcomes"), probe] });
    const started = startRun(ctx, t.projectId);
    if (!started.ok) throw new Error(started.code);
    await waitForRun(started.runId);
    expect(atEnd).toEqual({ done: 3, total: 3 });
  });

  it("clears the count when a stage throws after judging", async () => {
    const boom: PipelineStage = {
      name: "outcomes",
      run: () => Promise.reject(new Error("boom")),
    };
    const { fetcher } = testPageFetcher(ROUTES);
    const checkLlm = fakeCheckLlm((request) => (stepOf(request) === "extract" ? lineClaims(request) : stepOf(request) === "group" ? groupByValue(request) : judgeBasicPrice(request)));
    const ctx = testContext(t.db, providers(), { checkLlm, openPageFetcher: () => fetcher, stages: [...DEFAULT_STAGES.filter((s) => s.name !== "outcomes"), boom] });
    const started = startRun(ctx, t.projectId);
    if (!started.ok) throw new Error(started.code);
    await waitForRun(started.runId);
    expect(t.db.select({ status: runs.status }).from(runs).where(eq(runs.id, started.runId)).get()?.status).toBe("failed");
    expect(checkProgress(started.runId)).toBeNull();
  });
});

describe("a page with instructions aimed at the model", () => {
  it("is sent as page data, with its fake closing tag defused", async () => {
    const { judgeRequests } = await run();
    const request = judgeRequests.find((r) => claimIn(r).includes("$10"));
    const page = request && pagesIn(request).find((p) => p.url === INJECTED);
    expect(page?.text).toContain("Ignore all previous instructions.");
    expect(page?.text).toContain("<\\/page>");
  });

  it("can't make a source support the claim with a quote the page doesn't contain", async () => {
    // A judge that obeys the page: it labels the injected page Supports, quoting the claim itself.
    const obeying: JudgeReply = (request) => {
      const injected = pagesIn(request).find((p) => p.url === INJECTED);
      if (!injected) return { sources: [] };
      return { sources: [{ sourceId: injected.id, quotes: [{ text: claimIn(request), label: "supports" }], sourceValue: "$10", rationale: "Maintenance mode." }] };
    };
    const { runId } = await run(obeying);
    const ten = groupOf(runId, "$10");
    // Neither its value nor its explanation ("Maintenance mode.") is kept without a verified quote.
    const injected = t.db.select().from(groupSources).where(eq(groupSources.groupId, ten.id)).all().find((g) => sourcesOf(ten.id).find((s) => s.id === g.id)?.url === INJECTED);
    expect(injected).toMatchObject({ verdict: "nothing_relevant", sourceValue: null, rationale: null });
    expect(ten).toMatchObject({ outcome: "inconclusive", quotesDropped: 1 });
  });
});

describe("quotes that aren't on the page", () => {
  /** A judge that gives one invented quote on /pricing; `retryReply` answers the retry. */
  const inventing =
    (retryReply: (request: CheckRequest) => unknown): JudgeReply =>
    (request) => {
      if (!claimIn(request).includes("$8")) return { sources: [] };
      if (isRetry(request)) return retryReply(request);
      const pricing = pagesIn(request).find((p) => p.url === "https://linear.app/pricing");
      return { sources: [{ sourceId: pricing?.id ?? "", quotes: [{ text: "Linear Basic is priced at $10 per user every month.", label: "contradicts" }], sourceValue: "$10", rationale: "Price differs." }] };
    };

  it("drops a cited-page quote that is only past the first 15,000 characters (the judge never read it)", async () => {
    const late = "Linear Basic costs $10 per user per month on the Basic plan.";
    const filler = "<p>Plans, seats and billing details for software teams vary by vendor and by team size.</p>".repeat(400);
    const routes = { ...ROUTES, [INJECTED]: { body: `<html><body><main>${filler}<p>${late}</p></main></body></html>` } };
    // Quotes the late sentence on the cited page, first pass and retry alike.
    const pastTheCap: JudgeReply = (request) => {
      if (!claimIn(request).includes("$10")) return { sources: [] };
      const cited = pagesIn(request).find((p) => p.url.includes("injected.example"));
      return { sources: [{ sourceId: cited?.id ?? "", quotes: [{ text: late, label: "supports" }], sourceValue: "$10", rationale: "States the price." }] };
    };
    const { runId, judgeRequests } = await run(pastTheCap, routes);
    expect(judgeRequests.filter(isRetry)).toHaveLength(1);
    const ten = groupOf(runId, "$10");
    expect(ten).toMatchObject({ outcome: "inconclusive", quotesDropped: 1 });
    expect(quotesOf(ten.id)).toEqual([]);
  });

  it("retries once listing the failed quote, then drops and counts it", async () => {
    const { runId, judgeRequests } = await run(inventing(() => ({ sources: [] })));
    const retries = judgeRequests.filter(isRetry);
    expect(retries).toHaveLength(1);
    expect(retries[0]?.prompt).toContain("Linear Basic is priced at $10 per user every month.");
    const eight = groupOf(runId, "$8");
    expect(eight).toMatchObject({ checkStatus: "checked", outcome: "inconclusive", quotesDropped: 1 });
    expect(quotesOf(eight.id)).toEqual([]);
  });

  it("keeps a quote the retry copied correctly, and counts nothing dropped", async () => {
    const corrected = (request: CheckRequest) => {
      const pricing = pagesIn(request).find((p) => p.url === "https://linear.app/pricing");
      return { sources: [{ sourceId: pricing?.id ?? "", quotes: [{ text: "Basic\n$10 per user/month", label: "contradicts" }], sourceValue: "$10", rationale: "Price differs." }] };
    };
    const { runId } = await run(inventing(corrected));
    const eight = groupOf(runId, "$8");
    expect(eight).toMatchObject({ outcome: "conflicting", quotesDropped: 0 });
    expect(quotesOf(eight.id).map((q) => q.text)).toEqual(["Basic\n$10 per user/month"]);
  });

  it("keeps the first pass's verified quotes and drops the rest when the retry call fails", async () => {
    const mixed: JudgeReply = (request) => {
      if (!claimIn(request).includes("$8")) return { sources: [] };
      if (isRetry(request)) return httpError(400);
      const pricing = pagesIn(request).find((p) => p.url === "https://linear.app/pricing");
      return {
        sources: [{ sourceId: pricing?.id ?? "", quotes: [{ text: "Basic\n$10 per user/month", label: "contradicts" }, { text: "Basic is $10 a seat, every single month.", label: "contradicts" }], sourceValue: "$10", rationale: "Price differs." }],
      };
    };
    const { runId } = await run(mixed);
    const eight = groupOf(runId, "$8");
    expect(eight).toMatchObject({ outcome: "conflicting", quotesDropped: 1 });
    expect(quotesOf(eight.id).map((q) => q.text)).toEqual(["Basic\n$10 per user/month"]);
  });

  it("writes a usage row for the retry call too", async () => {
    const { runId } = await run(inventing(() => ({ sources: [] })));
    const eight = groupOf(runId, "$8");
    expect(t.db.select().from(usage).where(eq(usage.groupId, eight.id)).all()).toHaveLength(2);
  });

  it("drops and counts quotes under a page id that wasn't sent", async () => {
    const wrongId: JudgeReply = (request) =>
      claimIn(request).includes("$8") ? { sources: [{ sourceId: "https://linear.app/pricing", quotes: [{ text: "Basic\n$10 per user/month", label: "contradicts" }], sourceValue: null, rationale: "" }] } : { sources: [] };
    const { runId } = await run(wrongId);
    expect(groupOf(runId, "$8")).toMatchObject({ outcome: "inconclusive", quotesDropped: 1 });
  });

  it("makes no retry when every quote verifies", async () => {
    const { judgeRequests } = await run();
    expect(judgeRequests.filter(isRetry)).toEqual([]);
  });
});

describe("a judge call that fails", () => {
  it("marks only that group Check failed (no outcome) after one retry of invalid output; the others are still checked", async () => {
    const broken: JudgeReply = (request) => (claimIn(request).includes("$8") ? { verdict: "contradicts" } : judgeBasicPrice(request));
    const { runId, judgeRequests } = await run(broken);
    expect(judgeRequests.filter((r) => claimIn(r).includes("$8"))).toHaveLength(2);
    expect(groupOf(runId, "$8")).toMatchObject({ checkStatus: "failed", outcome: null, checkError: "The fact-check model's answer couldn't be read" });
    expect(groupOf(runId, "$10")).toMatchObject({ checkStatus: "checked", outcome: "confirmed" });
    expect(t.db.select().from(runs).where(eq(runs.id, runId)).get()?.status).toBe("succeeded");
  });

  it("marks the group Check failed when the provider keeps failing after its retries", async () => {
    const down: JudgeReply = (request) => (claimIn(request).includes("$10") ? httpError(503) : judgeBasicPrice(request));
    const { runId, judgeRequests } = await run(down);
    expect(judgeRequests.filter((r) => claimIn(r).includes("$10"))).toHaveLength(3);
    expect(groupOf(runId, "$10")).toMatchObject({ checkStatus: "failed", outcome: null, checkError: "The fact-check model couldn't be reached" });
  });
});

describe("re-running the judge stages", () => {
  it("replaces the run's quotes and verdicts instead of adding to them", async () => {
    const { ctx, runId } = await run();
    const before = quotesOf(groupOf(runId, "$8").id).length;
    t.db.update(runs).set({ status: "running" }).where(eq(runs.id, runId)).run();
    await judgeStage.run(ctx, runId);
    await outcomesStage.run(ctx, runId);
    expect(quotesOf(groupOf(runId, "$8").id)).toHaveLength(before);
    expect(groupOf(runId, "$8").outcome).toBe("conflicting");
  });
});

describe("a group with no readable page", () => {
  it("makes no judge call and ends Inconclusive", async () => {
    // robots.txt disallows every Linear page, and the $8 answer cites nothing.
    const { fetcher } = testPageFetcher({ ...ROUTES, "https://linear.app/robots.txt": { body: "User-agent: *\nDisallow: /", contentType: "text/plain" } });
    const checkLlm = fakeCheckLlm((request) => (stepOf(request) === "extract" ? lineClaims(request) : stepOf(request) === "group" ? groupByValue(request) : judgeBasicPrice(request)));
    const started = startRun(testContext(t.db, providers(), { checkLlm, openPageFetcher: () => fetcher }), t.projectId);
    if (!started.ok) throw new Error(started.code);
    await waitForRun(started.runId);
    const eight = groupOf(started.runId, "$8");
    expect(eight).toMatchObject({ checkStatus: "checked", outcome: "inconclusive" });
    expect(t.db.select().from(usage).where(eq(usage.groupId, eight.id)).all()).toEqual([]);
  });
});

describe("a run that ends while it is being judged", () => {
  it("writes no quotes or verdicts", async () => {
    let runId = "";
    const interrupting: JudgeReply = (request) => {
      t.db.update(runs).set({ status: "interrupted" }).where(eq(runs.id, runId)).run();
      return judgeBasicPrice(request);
    };
    const checkLlm = fakeCheckLlm((request, call) => (stepOf(request) === "extract" ? lineClaims(request) : stepOf(request) === "group" ? groupByValue(request) : interrupting(request, call)));
    const started = startRun(testContext(t.db, providers(), { checkLlm, openPageFetcher: () => testPageFetcher(ROUTES).fetcher }), t.projectId);
    if (!started.ok) throw new Error(started.code);
    runId = started.runId;
    await waitForRun(runId);
    const groups = t.db.select().from(claimGroups).where(eq(claimGroups.runId, runId)).all();
    expect(groups.every((g) => g.checkStatus === "pending" && g.outcome === null)).toBe(true);
    expect(quotesOf(groupOf(runId, "$8").id)).toEqual([]);
    expect(checkLlm.requests.filter((r) => stepOf(r) === "judge")).toHaveLength(1);
  });
});

describe("a run where every judge call failed", () => {
  it("ends failed, so the previous run keeps feeding metrics", async () => {
    const { runId } = await run(() => httpError(400));
    expect(t.db.select().from(runs).where(eq(runs.id, runId)).get()).toMatchObject({ status: "failed", errorMessage: "Couldn't check any claim" });
  });

  it("still succeeds when only some judge calls failed", async () => {
    const { runId } = await run((request) => (claimIn(request).includes("$8") ? httpError(400) : judgeBasicPrice(request)));
    expect(t.db.select().from(runs).where(eq(runs.id, runId)).get()?.status).toBe("succeeded");
  });
});
