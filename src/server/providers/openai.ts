import "server-only";
import { createOpenAI } from "@ai-sdk/openai";
import { type AnswerCitation, type ModelResponse, type ProviderAnswer, openaiBodySchema, openaiUrlCitationSchema } from "@/contract/answer";
import { UNREADABLE_BODY, callAnswerModel, tokenUsage } from "./shared";
import type { ProviderAdapter } from "./types";

/**
 * Cited URLs are the message's `url_citation` annotations in the raw body. The SDK's `sources` also
 * includes every page the search consulted (Spike A: 13 sources, 1 citation), so it isn't used.
 */
export function parseOpenAIResponse(response: ModelResponse): ProviderAnswer {
  const body = openaiBodySchema.safeParse(response.body);
  const citations: AnswerCitation[] = [];
  let searchCalls = 0;
  // A body we can't read (the provider changed its shape) must show, not pass as "no citations".
  let searchError: string | null = body.success ? null : UNREADABLE_BODY;

  for (const item of body.success ? body.data.output : []) {
    if (item.type === "web_search_call") {
      searchCalls++;
      if (item.status === "failed") searchError = "web search failed";
    }
    if (item.type !== "message") continue;
    for (const part of item.content ?? []) {
      for (const raw of part.annotations ?? []) {
        const c = openaiUrlCitationSchema.safeParse(raw);
        if (c.success) citations.push({ url: c.data.url, title: c.data.title ?? null, snippet: null });
      }
    }
  }

  const searches = body.success ? (body.data.tool_usage?.web_search?.num_requests ?? searchCalls) : null;
  const truncated = response.finishReason === "length" || (body.success && body.data.status === "incomplete");
  return { text: response.text, citations, usage: tokenUsage(response.usage, searches), searchError, truncated, raw: response.body };
}

export function createOpenAIAdapter(apiKey: string, modelId: string): ProviderAdapter {
  const openai = createOpenAI({ apiKey });
  return {
    provider: "openai",
    modelId,
    request: (prompt, signal) =>
      callAnswerModel({
        model: openai(modelId),
        prompt,
        signal,
        tools: { web_search: openai.tools.webSearch({ searchContextSize: "medium" }) },
      }),
    parse: parseOpenAIResponse,
  };
}
