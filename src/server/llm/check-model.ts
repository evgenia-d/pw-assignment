import "server-only";
import { createAnthropic } from "@ai-sdk/anthropic";
import { type LanguageModel, type ModelMessage, NoObjectGeneratedError, Output, generateText } from "ai";
import type { z } from "zod";
import type { TokenUsage } from "@/domain/cost";
import type { CheckModel } from "@/server/config/models";
import { tokenUsage } from "@/server/providers/shared";

/** One structured call to a fact-check model (extraction, grouping, later the judge). No tools, ever. */
export interface CheckRequest {
  model: CheckModel;
  /** Instructions only; untrusted text goes in `prompt`, inside delimited data blocks. */
  system: string;
  /**
   * A prefix identical across many calls (the judge's own-page bundle), sent before `prompt` with an
   * Anthropic prompt-cache breakpoint, so later calls read it from the cache.
   */
  cachedPrompt?: string;
  prompt: string;
  /** Sent to the provider as the output format. The caller still parses the value (`callRecorded`). */
  schema: z.ZodType;
  maxOutputTokens: number;
}

/**
 * The fact-check model client, passed in through the run context so tests use a fake. One attempt, no
 * retries (the caller retries). `value` is the parsed JSON output, unvalidated: output that fails the
 * schema comes back as a value (with its real usage), so `callRecorded` can retry it and still log the
 * tokens that were billed. Provider errors are thrown for `classifyError`.
 */
export interface CheckLlm {
  generate(request: CheckRequest, signal: AbortSignal): Promise<{ value: unknown; usage: TokenUsage }>;
}

/** Check calls never search: 0, not null, so their cost is known. */
const NO_SEARCHES = 0;

const CACHE_BREAKPOINT = { anthropic: { cacheControl: { type: "ephemeral" } } } as const;

/** The prompt as the SDK takes it: a plain string, or the cached prefix and the rest as two parts of one user message. */
function promptOf(request: CheckRequest): { prompt: string } | { messages: ModelMessage[] } {
  if (request.cachedPrompt === undefined) return { prompt: request.prompt };
  return {
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: request.cachedPrompt, providerOptions: CACHE_BREAKPOINT },
          { type: "text", text: request.prompt },
        ],
      },
    ],
  };
}

function parseJson(text: string | undefined): unknown {
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * A check client over AI SDK models (`model` maps a model id to a model; tests pass the SDK's mock).
 * Effort goes in Anthropic's provider options.
 */
export function createCheckLlm(model: (modelId: string) => LanguageModel): CheckLlm {
  return {
    async generate(request, signal) {
      try {
        const result = await generateText({
          model: model(request.model.modelId),
          instructions: request.system,
          ...promptOf(request),
          output: Output.object({ schema: request.schema }),
          providerOptions: { anthropic: { effort: request.model.effort } },
          maxRetries: 0,
          maxOutputTokens: request.maxOutputTokens,
          abortSignal: signal,
        });
        return { value: result.output, usage: tokenUsage(result.usage, NO_SEARCHES) };
      } catch (error) {
        // Invalid or cut-off JSON: billed, so hand back what came (the schema check fails and retries).
        if (NoObjectGeneratedError.isInstance(error) && error.usage) {
          return { value: parseJson(error.text), usage: tokenUsage(error.usage, NO_SEARCHES) };
        }
        throw error;
      }
    },
  };
}

/** The production client: Anthropic. Without a key every call fails (a run can't start without one anyway). */
export function createAnthropicCheckLlm(apiKey: string | undefined): CheckLlm {
  if (!apiKey) {
    return { generate: () => Promise.reject(new Error("ANTHROPIC_API_KEY is not set")) };
  }
  const anthropic = createAnthropic({ apiKey });
  return createCheckLlm((modelId) => anthropic(modelId));
}
