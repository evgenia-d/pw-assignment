import { describe, expect, it } from "vitest";
import { costByStage, costMicros, failedAttemptCost, groupsJudged, sumCosts } from "./cost";

const M = 1_000_000;
const opus = { inputPerMTok: 4 * M, outputPerMTok: 20 * M, cacheReadPerMTok: 200_000, cacheWritePerMTok: 5 * M };
const none = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, searches: 0 };

describe("costMicros", () => {
  it("prices input and output tokens per million", () => {
    expect(costMicros({ ...none, inputTokens: 1_000_000, outputTokens: 1_000 }, opus, 10_000)).toBe(4 * M + 20_000);
  });

  it("charges cached tokens at the cache prices, not the input price (input counts them)", () => {
    // 10,000 input of which 8,000 cache reads and 1,000 cache writes → 1,000 uncached.
    const usage = { ...none, inputTokens: 10_000, cacheReadTokens: 8_000, cacheWriteTokens: 1_000 };
    expect(costMicros(usage, opus, 10_000)).toBe(4_000 + 1_600 + 5_000);
  });

  it("adds the per-search price", () => {
    expect(costMicros({ ...none, searches: 3 }, opus, 10_000)).toBe(30_000);
  });

  it("returns an integer, rounding once at the end", () => {
    const result = costMicros({ ...none, inputTokens: 1, outputTokens: 1 }, opus, 0);
    expect(result).toBe(24); // 4 + 20 micro-dollars
    expect(Number.isInteger(costMicros({ ...none, inputTokens: 7, outputTokens: 3 }, { ...opus, inputPerMTok: 100_000 }, 0))).toBe(true);
  });

  it("is unknown (null), never 0, when a used token type has no price", () => {
    const unpriced = { inputPerMTok: null, outputPerMTok: null, cacheReadPerMTok: null, cacheWritePerMTok: null };
    expect(costMicros({ ...none, inputTokens: 100 }, unpriced, 2_500)).toBeNull();
  });

  it("is unknown when the model isn't in the price table", () => {
    expect(costMicros({ ...none, inputTokens: 100 }, undefined, 10_000)).toBeNull();
  });

  it("is unknown when the search count is unknown", () => {
    expect(costMicros({ ...none, inputTokens: 100, searches: null }, opus, 10_000)).toBeNull();
  });

  it("is 0 for an attempt that used nothing, even with unknown prices", () => {
    const unpriced = { inputPerMTok: null, outputPerMTok: null, cacheReadPerMTok: null, cacheWritePerMTok: null };
    expect(costMicros(none, unpriced, 2_500)).toBe(0);
  });
});

describe("failedAttemptCost", () => {
  it("is 0 for a request the provider refused (4xx, out of credits, rate limited)", () => {
    expect([failedAttemptCost("client"), failedAttemptCost("quota"), failedAttemptCost("rate_limit")]).toEqual([0, 0, 0]);
  });

  it("is 0 for a provider server error (5xx, e.g. a 529 overload): an error response isn't billed", () => {
    expect(failedAttemptCost("server")).toBe(0);
  });

  it("is unknown (null) for a failure that may have been billed", () => {
    expect([failedAttemptCost("timeout"), failedAttemptCost("network"), failedAttemptCost("invalid_response")]).toEqual([null, null, null]);
  });
});

describe("sumCosts", () => {
  it("adds known costs", () => {
    expect(sumCosts([0, 150, 10_000])).toBe(10_150);
  });

  it("is unknown when any part is unknown, never a partial sum", () => {
    expect(sumCosts([150, null])).toBeNull();
  });
});

describe("groupsJudged", () => {
  it("counts each group with a judge call once, failed checks included", () => {
    const rows = [
      { step: "judge" as const, groupId: "g1" },
      { step: "judge" as const, groupId: "g1" },
      { step: "judge" as const, groupId: "g2" },
      { step: "extract" as const, groupId: null },
      { step: "group" as const, groupId: "g3" },
      { step: "judge" as const, groupId: null },
    ];
    expect(groupsJudged(rows)).toBe(2);
  });
});

describe("costByStage", () => {
  const row = (step: "answer" | "extract" | "group" | "judge", costMicros: number | null) => ({ step, costMicros });

  it("sums each stage and the run total", () => {
    const result = costByStage([row("answer", 300), row("answer", 200), row("extract", 100), row("group", 50), row("judge", 400), row("judge", 450)], 2);
    expect(result).toMatchObject({ answer: 500, extract: 100, group: 50, judge: 850, total: 1_500 });
  });

  it("averages the fact-check cost (extract + group + judge) over the claim groups checked, rounded to a micro-dollar", () => {
    expect(costByStage([row("answer", 1_000), row("extract", 100), row("group", 1), row("judge", 900)], 3).perGroupChecked).toBe(334);
  });

  it("has no average when no group was checked", () => {
    expect(costByStage([row("extract", 100)], 0).perGroupChecked).toBeNull();
  });

  it("is unknown for a stage, the total and the average when any call in them has an unknown cost", () => {
    const result = costByStage([row("answer", 100), row("judge", null), row("judge", 50)], 1);
    expect(result).toMatchObject({ answer: 100, judge: null, total: null, perGroupChecked: null });
  });

  it("is 0 for a stage with no calls (a Re-check makes no answer calls)", () => {
    expect(costByStage([row("judge", 70)], 1)).toMatchObject({ answer: 0, extract: 0, group: 0, judge: 70, total: 70, perGroupChecked: 70 });
  });
});
