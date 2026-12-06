import "server-only";
import { createPerplexity } from "@ai-sdk/perplexity";
import type { AnswerCitation, ModelResponse, ProviderAnswer } from "@/contract/answer";
import { callAnswerModel, tokenUsage } from "./shared";
import type { ProviderAdapter } from "./types";

/**
 * UNVERIFIED against a real response (no paid credits for Spike A). Per the package source, the SDK maps
 * Perplexity's citations to `url` sources; the search count isn't mapped, so it is unknown (cost shows "unknown").
 */
export function parsePerplexityResponse(response: ModelResponse): ProviderAnswer {
  const citations: AnswerCitation[] = response.sources.flatMap((s) =>
    s.sourceType === "url" && s.url ? [{ url: s.url, title: s.title ?? null, snippet: null }] : [],
  );
  return { text: response.text, citations, usage: tokenUsage(response.usage, null), searchError: null, truncated: response.finishReason === "length", raw: response.body };
}

export function createPerplexityAdapter(apiKey: string, modelId: string): ProviderAdapter {
  const perplexity = createPerplexity({ apiKey });
  return {
    provider: "perplexity",
    modelId,
    request: (prompt, signal) => callAnswerModel({ model: perplexity(modelId), prompt, signal }),
    parse: parsePerplexityResponse,
  };
}
