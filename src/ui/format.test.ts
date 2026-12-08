import { describe, expect, it } from "vitest";
import { citeLabels, failedRunText, money } from "./format";

describe("money", () => {
  it("shows three decimals under $0.10 so a per-claim cost isn't rounded away", () => {
    expect(money(66_000)).toBe("$0.066");
    expect(money(2_840_000)).toBe("$2.84");
  });

  it("says unknown for a call with no known price, never $0", () => {
    expect(money(null)).toBe("unknown");
    expect(money(0)).toBe("$0");
  });

  it("uses one precision for every row of a breakdown when asked", () => {
    expect([220_000, 51_000, 5_840_000].map((m) => money(m, { cents: true }))).toEqual(["$0.22", "$0.05", "$5.84"]);
  });

  it("shows a tiny non-zero amount in a breakdown as under a cent, not $0.00", () => {
    expect(money(3_000, { cents: true })).toBe("<$0.01");
  });

  it("shows a stage that cost nothing at the breakdown's precision", () => {
    expect(money(0, { cents: true })).toBe("$0.00");
  });
});

describe("citeLabels", () => {
  it("names each cited page by its host", () => {
    expect(citeLabels(["https://www.ones.com/blog/a", "https://linear.app/pricing"])).toEqual(["ones.com", "linear.app"]);
  });

  it("adds the path when two cited pages share a host, so they don't read as one", () => {
    expect(citeLabels(["https://ones.com/blog/a", "https://www.ones.com/blog/b/"])).toEqual(["ones.com/blog/a", "ones.com/blog/b"]);
  });
});

describe("failedRunText", () => {
  const now = Date.parse("2026-12-06T10:02:00.000Z");
  const failed = { finishedAt: "2026-12-06T10:00:00.000Z", status: "failed" as const, errorMessage: "No provider returned an answer" };

  it("says why a later run failed and that the shown run is the one before", () => {
    expect(failedRunText(failed, now, true)).toBe("The run 2 min ago failed (No provider returned an answer), so this is the one before");
  });

  it("says why the run failed when there is no earlier run to show", () => {
    expect(failedRunText(failed, now, false)).toBe("The run 2 min ago failed: No provider returned an answer");
  });

  it("says an interrupted run was interrupted, without repeating the reason", () => {
    const interrupted = { ...failed, status: "interrupted" as const, errorMessage: "Interrupted by a server restart" };
    expect(failedRunText(interrupted, now, true)).toBe("The run 2 min ago was interrupted, so this is the one before");
    expect(failedRunText(interrupted, now, false)).toBe("The run 2 min ago was interrupted");
  });

  it("leaves the reason out when none was stored", () => {
    expect(failedRunText({ ...failed, errorMessage: null }, now, false)).toBe("The run 2 min ago failed");
  });
});
