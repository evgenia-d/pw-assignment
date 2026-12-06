import "server-only";
import { createAnthropic } from "@ai-sdk/anthropic";
import {
  type AnswerCitation,
  type ModelResponse,
  type ProviderAnswer,
  anthropicBodySchema,
  anthropicCitationSchema,
  anthropicSearchErrorSchema,
} from "@/contract/answer";
import { UNREADABLE_BODY, callAnswerModel, tokenUsage } from "./shared";
import type { ProviderAdapter } from "./types";

/** SPEC: up to 5 searches per answer. */
const MAX_SEARCHES = 5;

/**
 * Cited URLs are the text blocks' `web_search_result_location` citations in the raw body. The SDK's
 * `sources` lists every search result consulted (Spike A: 10 consulted, 6 cited), so it isn't used.
 */
export function parseAnthropicResponse(response: ModelResponse): ProviderAnswer {
  const body = anthropicBodySchema.safeParse(response.body);
  const citations: AnswerCitation[] = [];
  // A body we can't read (the provider changed its shape) must show, not pass as "no citations".
  let searchError: string | null = body.success ? null : UNREADABLE_BODY;

  for (const block of body.success ? body.data.content : []) {
    if (block.type === "text") {
      for (const raw of block.citations ?? []) {
        const c = anthropicCitationSchema.safeParse(raw);
        if (c.success) citations.push({ url: c.data.url, title: c.data.title ?? null, snippet: c.data.cited_text ?? null });
      }
    } else if (block.type === "web_search_tool_result") {
      const error = anthropicSearchErrorSchema.safeParse(block.content);
      if (error.success) searchError = error.data.error_code;
    }
  }

  const searches = body.success ? (body.data.usage?.server_tool_use?.web_search_requests ?? 0) : null;
  // pause_turn: the server paused a long search turn; the SDK reports it as "stop", so read the body.
  const stop = body.success ? body.data.stop_reason : null;
  const truncated = response.finishReason === "length" || stop === "max_tokens" || stop === "pause_turn";
  return { text: response.text, citations, usage: tokenUsage(response.usage, searches), searchError, truncated, raw: response.body };
}

export function createAnthropicAdapter(apiKey: string, modelId: string): ProviderAdapter {
  const anthropic = createAnthropic({ apiKey });
  return {
    provider: "anthropic",
    modelId,
    request: (prompt, signal) =>
      callAnswerModel({
        model: anthropic(modelId),
        prompt,
        signal,
        // 20250305, not 20260318: the newer tool filters results through code execution and returns no citations (Spike A).
        tools: { web_search: anthropic.tools.webSearch_20250305({ maxUses: MAX_SEARCHES }) },
      }),
    parse: parseAnthropicResponse,
  };
}
