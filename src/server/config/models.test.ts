import { describe, expect, it } from "vitest";
import { modelsFor, priceTable } from "./models";

describe("modelsFor", () => {
  it("uses cheap answer models in the dev tier", () => {
    expect(modelsFor("dev").answers).toEqual({
      anthropic: "claude-haiku-5-5",
      openai: "gpt-6-luna",
      perplexity: "perplexity/sonar",
    });
  });

  it("uses flagship answer models in the demo tier, Perplexity pinned", () => {
    expect(modelsFor("demo").answers).toEqual({
      anthropic: "claude-opus-5-5",
      openai: "gpt-6.2-astra",
      perplexity: "perplexity/sonar",
    });
  });

  it("checks with the same models in every tier", () => {
    for (const tier of ["dev", "demo"] as const) {
      const models = modelsFor(tier);
      expect(models.extract).toEqual({ modelId: "claude-sonnet-5-5", effort: "medium" });
      expect(models.group).toEqual({ modelId: "claude-sonnet-5-5", effort: "medium" });
      expect(models.judge).toEqual({ modelId: "claude-opus-5-5", effort: "high" });
    }
  });
});

describe("priceTable", () => {
  it("has a price for every model either tier uses", () => {
    for (const tier of ["dev", "demo"] as const) {
      const models = modelsFor(tier);
      const ids = [...Object.values(models.answers), models.extract.modelId, models.group.modelId, models.judge.modelId];
      for (const modelId of ids) expect(priceTable.models[modelId], modelId).toBeDefined();
    }
  });

  it("stores every price as integer micro-dollars", () => {
    const prices = [
      ...Object.values(priceTable.models).flatMap((p) => [
        p.inputPerMTok,
        p.outputPerMTok,
        p.cacheReadPerMTok,
        p.cacheWritePerMTok,
      ]),
      ...Object.values(priceTable.searchPerCall),
    ].filter((p): p is number => p !== null);

    for (const price of prices) expect(Number.isSafeInteger(price) && price >= 0, String(price)).toBe(true);
  });
});
