import { describe, expect, it } from "vitest";
import { backoffMs, isRetryable } from "./retry";

describe("isRetryable", () => {
  it("retries rate limits, server errors and network errors", () => {
    expect(isRetryable("rate_limit")).toBe(true);
    expect(isRetryable("server")).toBe(true);
    expect(isRetryable("network")).toBe(true);
  });

  it("never retries an out-of-credits 429", () => {
    expect(isRetryable("quota")).toBe(false);
  });

  it("never retries other 4xx", () => {
    expect(isRetryable("client")).toBe(false);
  });

  it("doesn't retry a timeout (the cell fails after 120s)", () => {
    expect(isRetryable("timeout")).toBe(false);
  });
});

describe("backoffMs", () => {
  it("doubles from 2s", () => {
    expect([backoffMs(1), backoffMs(2)]).toEqual([2_000, 4_000]);
  });

  it("honours a short retry-after", () => {
    expect(backoffMs(1, 5_000)).toBe(5_000);
  });

  it("gives up (null) when retry-after is over a minute, since 2s and 4s would hit the limit again", () => {
    expect(backoffMs(1, 120_000)).toBeNull();
  });
});
