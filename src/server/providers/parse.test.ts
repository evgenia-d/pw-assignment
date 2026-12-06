import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type ModelResponse, providerAnswerSchema, recordedAnswerSchema } from "@/contract/answer";
import { parseAnthropicResponse } from "./anthropic";
import { parseOpenAIResponse } from "./openai";
import { parsePerplexityResponse } from "./perplexity";

/** Committed recordings from scripts/record-answers.ts (dev tier, 2026-12-05). */
function recorded(provider: "anthropic" | "openai"): ModelResponse {
  const file = `fixtures/answers/${provider}/03-how-much-does-linear-cost-per-user.json`;
  return recordedAnswerSchema.parse(JSON.parse(readFileSync(file, "utf8"))).response;
}

const usage = { inputTokens: 100, inputTokenDetails: { cacheReadTokens: 0, cacheWriteTokens: 0 }, outputTokens: 10 };

describe("parseAnthropicResponse", () => {
  const response = recorded("anthropic");
  const answer = parseAnthropicResponse(response);

  it("returns a valid provider answer", () => {
    expect(providerAnswerSchema.safeParse(answer).success).toBe(true);
  });

  it("takes citations from the text blocks, not the consulted search results", () => {
    expect(response.sources).toHaveLength(10);
    expect(answer.citations.map((c) => c.url)).toEqual([
      "https://lifestack.ai/blog/linear-pricing",
      "https://www.usecarly.com/blog/linear-pricing/",
      "https://tools8020.com/tools/linear/pricing/",
      "https://lifestack.ai/blog/linear-pricing",
      "https://lifestack.ai/blog/linear-pricing",
      "https://tools8020.com/tools/linear/pricing/",
      "https://techpresso.co/blog/linear-pricing",
    ]);
  });

  it("keeps the cited text as the snippet", () => {
    expect(answer.citations[0]?.snippet).toMatch(/\S/);
  });

  it("reads the search count from server_tool_use", () => {
    expect(answer.usage.searches).toBe(1);
    expect(answer.usage.inputTokens).toBe(14875);
  });

  it("records a web search error that came back as a 200", () => {
    const body = { content: [{ type: "web_search_tool_result", content: { type: "web_search_tool_result_error", error_code: "max_uses_exceeded" } }, { type: "text", text: "Linear costs $10." }] };
    const result = parseAnthropicResponse({ text: "Linear costs $10.", usage, sources: [], body });
    expect(result.searchError).toBe("max_uses_exceeded");
    expect(result.citations).toEqual([]);
  });

  it("flags a body it can't read instead of silently dropping the citations", () => {
    const result = parseAnthropicResponse({ text: "x", usage, sources: [], body: { renamed: [] } });
    expect(result.searchError).toBe("unreadable response body");
    expect(result.usage.searches).toBeNull();
  });

  it("flags an answer cut off at the token limit", () => {
    const body = { stop_reason: "max_tokens", content: [{ type: "text", text: "Linear costs" }] };
    expect(parseAnthropicResponse({ text: "Linear costs", usage, sources: [], body }).truncated).toBe(true);
  });

  it("flags a paused turn (the SDK reports it as a normal stop)", () => {
    const body = { stop_reason: "pause_turn", content: [{ type: "text", text: "Let me search" }] };
    expect(parseAnthropicResponse({ text: "Let me search", usage, sources: [], body }).truncated).toBe(true);
  });

  it("doesn't flag a complete answer", () => {
    expect(parseAnthropicResponse(recorded("anthropic")).truncated).toBe(false);
  });

  it("ignores citation types it doesn't know", () => {
    const body = { content: [{ type: "text", text: "x", citations: [{ type: "char_location", cited_text: "x" }] }] };
    expect(parseAnthropicResponse({ text: "x", usage, sources: [], body }).citations).toEqual([]);
  });
});

describe("parseOpenAIResponse", () => {
  const response = recorded("openai");
  const answer = parseOpenAIResponse(response);

  it("returns a valid provider answer", () => {
    expect(providerAnswerSchema.safeParse(answer).success).toBe(true);
  });

  it("takes citations from url_citation annotations, not the consulted sources", () => {
    expect(response.sources).toHaveLength(21);
    expect(answer.citations).toEqual([{ url: "https://linear.app/pricing?utm_source=openai", title: "Pricing – Linear", snippet: null }]);
  });

  it("reads the search count from tool_usage", () => {
    expect(answer.usage.searches).toBe(1);
  });

  it("counts cache reads as cache reads", () => {
    expect(answer.usage).toMatchObject({ inputTokens: 8447, cacheReadTokens: 4447, cacheWriteTokens: 0 });
  });

  it("flags a body it can't read instead of silently dropping the citations", () => {
    expect(parseOpenAIResponse({ text: "x", usage, sources: [], body: { renamed: [] } }).searchError).toBe("unreadable response body");
  });

  it("flags an incomplete response cut off at the token limit", () => {
    const body = { status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, output: [] };
    expect(parseOpenAIResponse({ text: "Linear", usage, sources: [], body }).truncated).toBe(true);
  });

  it("doesn't flag a complete answer", () => {
    expect(parseOpenAIResponse(recorded("openai")).truncated).toBe(false);
  });

  it("records a failed web search call", () => {
    const body = { output: [{ type: "web_search_call", status: "failed" }, { type: "message", content: [{ type: "output_text", annotations: [] }] }] };
    expect(parseOpenAIResponse({ text: "x", usage, sources: [], body }).searchError).toBe("web search failed");
  });
});

describe("parsePerplexityResponse", () => {
  it("takes citations from the SDK's url sources", () => {
    const sources = [
      { sourceType: "url", url: "https://linear.app/pricing", title: "Pricing" },
      { sourceType: "document", title: "x" },
    ];
    const result = parsePerplexityResponse({ text: "Linear costs $10[1].", usage, sources, body: {} });
    expect(result.citations).toEqual([{ url: "https://linear.app/pricing", title: "Pricing", snippet: null }]);
  });

  it("flags an answer the SDK reports as cut off by length", () => {
    expect(parsePerplexityResponse({ text: "x", usage, sources: [], body: {}, finishReason: "length" }).truncated).toBe(true);
  });

  it("reports the search count as unknown", () => {
    expect(parsePerplexityResponse({ text: "x", usage, sources: [], body: {} }).usage.searches).toBeNull();
  });
});
