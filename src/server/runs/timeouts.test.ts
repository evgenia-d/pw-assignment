import { describe, expect, it } from "vitest";
import { EXTRACT_TIMEOUT_MS } from "@/server/pipeline/extract";
import { ANSWER_TIMEOUT_MS } from "./context";

describe("call timeouts (SPEC: 120 s per call)", () => {
  it("gives an answer call 120 s", () => {
    expect(ANSWER_TIMEOUT_MS).toBe(120_000);
  });

  it("gives an extraction call 120 s", () => {
    expect(EXTRACT_TIMEOUT_MS).toBe(120_000);
  });
});
