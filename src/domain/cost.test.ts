import { describe, expect, it } from "vitest";
import { costMicros, failedAttemptCost, sumCosts } from "./cost";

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
