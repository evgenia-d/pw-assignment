import "server-only";
import { type LanguageModel, type ToolSet, generateText } from "ai";
import type { ModelResponse } from "@/contract/answer";
import type { TokenUsage } from "@/domain/cost";
import type { AnswerProvider, ProviderAdapter } from "./types";

/** Code shared by the provider adapters: the one answer-model call and the SDK-usage mapping. */

export function toAnswerProvider(adapter: ProviderAdapter): AnswerProvider {
  return {
    provider: adapter.provider,
    modelId: adapter.modelId,
    ask: async (prompt, signal) => adapter.parse(await adapter.request(prompt, signal)),
  };
}

/** searchError when the raw body doesn't match the provider schema: citations and search count are unknown. */
export const UNREADABLE_BODY = "unreadable response body";

/** Answers can run long with search; capped so a runaway answer can't run up cost. */
export const ANSWER_MAX_OUTPUT_TOKENS = 4_000;

/**
 * The one place answer models are called: no system prompt (SPEC), the SDK's own retries off
 * (our wrapper retries and logs every attempt), the raw body kept for citation parsing.
 */
export async function callAnswerModel(args: {
  model: LanguageModel;
  prompt: string;
  signal: AbortSignal;
  tools?: ToolSet;
}): Promise<ModelResponse> {
  const result = await generateText({
    model: args.model,
    prompt: args.prompt,
    tools: args.tools,
    maxRetries: 0,
    maxOutputTokens: ANSWER_MAX_OUTPUT_TOKENS,
    abortSignal: args.signal,
    include: { responseBody: true },
  });
  return { text: result.text, finishReason: result.finishReason, usage: result.usage, sources: result.sources, body: result.finalStep.response.body };
}

/** AI SDK usage → our token usage. The SDK's inputTokens already include cache reads and writes. */
export function tokenUsage(usage: ModelResponse["usage"], searches: number | null): TokenUsage {
  return {
    inputTokens: usage.inputTokens ?? 0,
    outputTokens: usage.outputTokens ?? 0,
    cacheReadTokens: usage.inputTokenDetails?.cacheReadTokens ?? 0,
    cacheWriteTokens: usage.inputTokenDetails?.cacheWriteTokens ?? 0,
    searches,
  };
}
