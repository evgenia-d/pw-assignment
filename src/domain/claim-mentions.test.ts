import { describe, expect, it } from "vitest";
import { mentionCounts } from "./claim-mentions";

describe("mentionCounts", () => {
  it("counts distinct answers, with a per-model breakdown", () => {
    const counts = mentionCounts([
      { answerId: "1", provider: "anthropic" },
      { answerId: "1", provider: "anthropic" },
      { answerId: "2", provider: "openai" },
      { answerId: "3", provider: "anthropic" },
    ]);
    expect(counts).toEqual({ total: 3, byProvider: { anthropic: 2, openai: 1 } });
  });
});
