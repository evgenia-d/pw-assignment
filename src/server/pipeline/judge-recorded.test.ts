/** The Spike B claims and two plan-list claims end to end, judged by recorded real judge outputs (fixtures/judge/linear/, scripts/record-judge.ts). */
import { readFileSync } from "node:fs";
import { asc, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { recordedCheckSchema } from "@/contract/llm/recorded";
import { decidedBy } from "@/domain/verdicts";
import { claimGroups, groupSources, quotes, snapshots } from "@/server/db/schema";
import type { CheckRequest } from "@/server/llm/check-model";
import { waitForRun } from "@/server/runs/registry";
import { startRun } from "@/server/runs/runner";
import { claimIn, groupByValue, lineClaims, pagesIn } from "@/server/testing/check-fakes";
import { testPageFetcher } from "@/server/testing/fetch-fakes";
import { type TestDb, answer, fakeCheckLlm, fakeProvider, seededTestDb, stepOf, testContext } from "@/server/testing/helpers";

const PRICE_PROMPT = "How much does Linear cost per user?";

const fixtureInput = z.object({ pages: z.array(z.object({ id: z.string(), url: z.string() })) });

function fixture(id: string) {
  const record = recordedCheckSchema.parse(JSON.parse(readFileSync(`fixtures/judge/linear/${id}.json`, "utf8")));
  return { output: record.output, pages: fixtureInput.parse(record.input).pages };
}

const FIXTURES = { basic10: fixture("basic-10"), basic8: fixture("basic-8"), founded: fixture("founded-2019"), free: fixture("free-plan"), plus: fixture("plus-plan") };

const OTHER_ANSWER = "Linear was founded in 2019.\nLinear has a free plan.\nLinear offers a Plus plan.";

/** The recorded judge output for the group's value (groupByValue's canonical text is "Linear: <value>."). */
function recordedJudge(request: CheckRequest) {
  const claim = claimIn(request);
  if (claim.includes("$10")) return FIXTURES.basic10.output;
  if (claim.includes("$8")) return FIXTURES.basic8.output;
  if (claim.includes("free plan")) return FIXTURES.free.output;
  if (claim.includes("Plus plan")) return FIXTURES.plus.output;
  if (claim.includes("founded")) return FIXTURES.founded.output;
  throw new Error(`no recorded judge output for ${claim}`);
}

/** lineClaims gives every claim without a price the value "available"; use the sentence so each claim is its own group. */
function sentenceClaims(request: CheckRequest) {
  return { claims: lineClaims(request).claims.map((c) => (c.value === "available" ? { ...c, value: c.text } : c)) };
}

let t: TestDb;
let runId = "";
let judgeRequests: CheckRequest[] = [];

beforeAll(async () => {
  t = seededTestDb();
  const providers = [
    fakeProvider("anthropic", (prompt) => answer(prompt === PRICE_PROMPT ? "Linear Basic costs $10 per user per month." : OTHER_ANSWER)),
    fakeProvider("openai", (prompt) => answer(prompt === PRICE_PROMPT ? "Linear Basic costs $8 per user per month." : "Linear was founded in 2019.")),
  ];
  const checkLlm = fakeCheckLlm((request) => {
    const step = stepOf(request);
    return step === "extract" ? sentenceClaims(request) : step === "group" ? groupByValue(request) : recordedJudge(request);
  });
  const ctx = testContext(t.db, providers, { checkLlm, openPageFetcher: () => testPageFetcher().fetcher });
  const started = startRun(ctx, t.projectId);
  if (!started.ok) throw new Error(started.code);
  runId = started.runId;
  await waitForRun(runId);
  judgeRequests = checkLlm.requests.filter((r) => stepOf(r) === "judge");
});
afterAll(() => {
  t.close();
});

function group(value: string) {
  const g = t.db.select().from(claimGroups).where(eq(claimGroups.runId, runId)).all().find((row) => row.canonicalText.includes(value));
  if (!g) throw new Error(`no group for ${value}`);
  const sources = t.db
    .select({ id: groupSources.id, tier: groupSources.tier, verdict: groupSources.verdict, sourceValue: groupSources.sourceValue, url: snapshots.normalizedUrl, pageText: snapshots.text })
    .from(groupSources)
    .innerJoin(snapshots, eq(snapshots.id, groupSources.snapshotId))
    .where(eq(groupSources.groupId, g.id))
    .orderBy(asc(groupSources.position))
    .all();
  const stored = t.db.select().from(quotes).where(inArray(quotes.groupSourceId, sources.map((s) => s.id))).all();
  return { ...g, sources, quotes: stored };
}

describe("the Spike B claims, judged by recorded outputs", () => {
  it("sends the pages with the same ids and URLs the recordings were made with", () => {
    for (const request of judgeRequests) {
      expect(pagesIn(request).map((p) => ({ id: p.id, url: p.url }))).toEqual(FIXTURES.basic10.pages);
    }
  });

  it("confirms Basic at $10 from /pricing", () => {
    const ten = group("$10");
    expect(ten).toMatchObject({ checkStatus: "checked", outcome: "confirmed", quotesDropped: 0 });
    expect(decidedBy(ten.sources, "confirmed").map((s) => [s.url, s.sourceValue])).toEqual([["https://linear.app/pricing", "$10 per user/month"]]);
  });

  it("conflicts Basic at $8, with the /pricing quote showing $10", () => {
    const eight = group("$8");
    expect(eight).toMatchObject({ outcome: "conflicting", needsUpdate: false, quotesDropped: 0 });
    const [pricing] = decidedBy(eight.sources, "conflicting");
    expect(pricing?.url).toBe("https://linear.app/pricing");
    expect(eight.quotes.find((q) => q.groupSourceId === pricing?.id)?.text).toBe("Basic\n$10 per user/month\nBilled yearly");
  });

  it("confirms the founding year from /about", () => {
    const founded = group("founded");
    expect(founded.outcome).toBe("confirmed");
    expect(decidedBy(founded.sources, "confirmed").map((s) => s.url)).toEqual(["https://linear.app/about"]);
  });

  it("confirms the free plan: /switch leaving Free out of its list is not a contradiction", () => {
    const free = group("free plan");
    expect(free.outcome).toBe("confirmed");
    expect(free.sources.filter((s) => s.verdict === "contradicts" || s.verdict === "mixed").map((s) => s.url)).toEqual([]);
  });

  it("conflicts a retired plan name with the /pricing plan table, which leaves it out", () => {
    const plus = group("Plus plan");
    expect(plus.outcome).toBe("conflicting");
    // /switch counts too: its sentence names the complete set of paid tiers, and Plus would be one. (For "free
    // plan" the same sentence is only related: Free isn't a paid tier.)
    expect(decidedBy(plus.sources, "conflicting").map((s) => s.url)).toEqual(["https://linear.app/pricing", "https://linear.app/switch"]);
  });

  it("stores every quote as the page's own text at its offsets", () => {
    for (const value of ["$10", "$8", "founded", "free plan", "Plus plan"]) {
      const g = group(value);
      for (const q of g.quotes) {
        const page = g.sources.find((s) => s.id === q.groupSourceId)?.pageText;
        expect(page?.slice(q.start, q.end)).toBe(q.text);
      }
    }
  });
});
