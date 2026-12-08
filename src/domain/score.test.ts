import { describe, expect, it } from "vitest";
import { accuracy } from "./score";

const m = (answerId: string, groupId: string, provider: "anthropic" | "openai", outcome: "confirmed" | "conflicting" | "inconclusive" | null, thirdPartyOnly = false) => ({
  answerId,
  groupId,
  provider,
  outcome,
  thirdPartyOnly,
});

describe("accuracy", () => {
  it("is confirmed mentions ÷ checked mentions, with Inconclusive in the denominator", () => {
    const result = accuracy([m("a1", "g1", "anthropic", "confirmed"), m("a2", "g2", "anthropic", "conflicting"), m("a3", "g3", "anthropic", "inconclusive"), m("a4", "g1", "anthropic", "confirmed")], ["anthropic"]);
    expect(result.overall).toEqual({ confirmed: 2, confirmedThirdPartyOnly: 0, conflicting: 1, inconclusive: 1, checked: 4, score: 0.5 });
  });

  it("leaves Check failed out of the denominator", () => {
    const result = accuracy([m("a1", "g1", "anthropic", "confirmed"), m("a2", "g2", "anthropic", null)], ["anthropic"]);
    expect(result.overall).toMatchObject({ checked: 1, score: 1 });
  });

  it("counts an answer once per claim group (a claim mention), even when it made the claim twice", () => {
    const result = accuracy([m("a1", "g1", "anthropic", "confirmed"), m("a1", "g1", "anthropic", "confirmed"), m("a2", "g2", "anthropic", "conflicting")], ["anthropic"]);
    expect(result.overall).toMatchObject({ confirmed: 1, checked: 2, score: 0.5 });
  });

  it("scores each model on its own mentions", () => {
    const result = accuracy([m("a1", "g1", "anthropic", "confirmed"), m("b1", "g2", "openai", "conflicting"), m("b2", "g1", "openai", "confirmed")], ["anthropic", "openai"]);
    expect(result.byProvider).toEqual([
      { provider: "anthropic", accuracy: { confirmed: 1, confirmedThirdPartyOnly: 0, conflicting: 0, inconclusive: 0, checked: 1, score: 1 } },
      { provider: "openai", accuracy: { confirmed: 1, confirmedThirdPartyOnly: 0, conflicting: 1, inconclusive: 0, checked: 2, score: 0.5 } },
    ]);
  });

  it("has no score (shown —), not 0, when nothing was checked", () => {
    expect(accuracy([m("a1", "g1", "anthropic", null)], ["anthropic"]).overall.score).toBeNull();
    expect(accuracy([], ["anthropic"]).overall).toEqual({ confirmed: 0, confirmedThirdPartyOnly: 0, conflicting: 0, inconclusive: 0, checked: 0, score: null });
  });

  it("gives a model with no checked mentions no score while the others have one", () => {
    const result = accuracy([m("a1", "g1", "anthropic", "confirmed")], ["anthropic", "openai"]);
    expect(result.byProvider[1]).toEqual({ provider: "openai", accuracy: { confirmed: 0, confirmedThirdPartyOnly: 0, conflicting: 0, inconclusive: 0, checked: 0, score: null } });
  });

  it("counts confirmed mentions that rest only on third-party pages, and still scores them as confirmed", () => {
    const result = accuracy([m("a1", "g1", "anthropic", "confirmed", true), m("a2", "g2", "anthropic", "confirmed"), m("a3", "g3", "anthropic", "inconclusive")], ["anthropic"]);
    expect(result.overall).toMatchObject({ confirmed: 2, confirmedThirdPartyOnly: 1, checked: 3 });
  });
});
