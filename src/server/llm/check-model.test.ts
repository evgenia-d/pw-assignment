import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { groupingOutputSchema } from "@/contract/llm/grouping";
import { type CheckRequest, createCheckLlm } from "./check-model";

function modelReturning(text: string, finish: "stop" | "length" = "stop") {
  return new MockLanguageModelV4({
    doGenerate: () =>
      Promise.resolve({
        content: [{ type: "text", text }],
        finishReason: { unified: finish, raw: undefined },
        usage: {
          inputTokens: { total: 1_200, noCache: 1_200, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 300, text: 300, reasoning: undefined },
        },
        warnings: [],
      }),
  });
}

const request: CheckRequest = {
  model: { modelId: "claude-sonnet-5-5", effort: "medium" },
  system: "Group claims.",
  prompt: "<claims>...</claims>",
  schema: groupingOutputSchema,
  maxOutputTokens: 100,
};

describe("createCheckLlm", () => {
  it("returns the parsed output and its usage, with 0 searches", async () => {
    const llm = createCheckLlm(() => modelReturning('{"groups":[{"canonicalText":"Linear costs $10.","claimIds":["c1"]}]}'));
    const out = await llm.generate(request, AbortSignal.timeout(1_000));
    expect(out.value).toEqual({ groups: [{ canonicalText: "Linear costs $10.", claimIds: ["c1"] }] });
    expect(out.usage).toMatchObject({ inputTokens: 1_200, outputTokens: 300, searches: 0 });
  });

  it("hands back cut-off JSON as an unparsed value with its real usage instead of throwing", async () => {
    const llm = createCheckLlm(() => modelReturning('{"groups":[{"canonicalText":"Linear co', "length"));
    const out = await llm.generate(request, AbortSignal.timeout(1_000));
    expect(out.value).toBeUndefined();
    expect(out.usage.outputTokens).toBe(300);
  });

  it("hands back JSON that fails the schema as a value, so the caller's schema check retries it", async () => {
    const llm = createCheckLlm(() => modelReturning('{"groups":[{"claimIds":[]}]}'));
    const out = await llm.generate(request, AbortSignal.timeout(1_000));
    expect(groupingOutputSchema.safeParse(out.value).success).toBe(false);
    expect(out.usage.inputTokens).toBe(1_200);
  });
});
