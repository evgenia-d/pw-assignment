import { describe, expect, it } from "vitest";
import { MAX_PAGE_BYTES, PAGE_TIMEOUT_MS } from "@/domain/evidence-vocab";
import { ANSWER_TIMEOUT_MS, EXTRACT_TIMEOUT_MS, GROUP_TIMEOUT_MS, JUDGE_TIMEOUT_MS } from "./timeouts";

describe("call limits (SPEC)", () => {
  it("gives answer and extraction calls 120 s", () => {
    expect([ANSWER_TIMEOUT_MS, EXTRACT_TIMEOUT_MS]).toEqual([120_000, 120_000]);
  });

  it("gives grouping and judging calls 180 s", () => {
    expect([GROUP_TIMEOUT_MS, JUDGE_TIMEOUT_MS]).toEqual([180_000, 180_000]);
  });

  it("fetches a page for at most 15 s and 2 MB", () => {
    expect([PAGE_TIMEOUT_MS, MAX_PAGE_BYTES]).toEqual([15_000, 2 * 1024 * 1024]);
  });
});
