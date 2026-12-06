/**
 * Shapes around answer providers: what an adapter returns, the slice of an AI SDK result it reads
 * (also what `fixtures/answers/` records), and the parts of each provider's raw response body we use.
 * Provider bodies are untrusted and change shape: schemas are loose and every field we don't need is ignored.
 */
import { z } from "zod";
import type { TokenUsage } from "@/domain/cost";
import { PROVIDERS } from "@/domain/runs";

const count = z.number().int().nonnegative();

/** Mirrors `TokenUsage` in src/domain/cost.ts (domain stays zod-free); `satisfies` makes drift a compile error. */
export const tokenUsageSchema = z.object({
  inputTokens: count,
  outputTokens: count,
  cacheReadTokens: count,
  cacheWriteTokens: count,
  /** null = the provider doesn't report it. */
  searches: count.nullable(),
}) satisfies z.ZodType<TokenUsage>;

export const answerCitationSchema = z.object({
  url: z.string().min(1),
  title: z.string().nullable(),
  snippet: z.string().nullable(),
});

/** What every provider adapter returns. */
export const providerAnswerSchema = z.object({
  text: z.string(),
  citations: z.array(answerCitationSchema),
  usage: tokenUsageSchema,
  /** The search tool failed but the model still answered (e.g. Anthropic's 200 with an error block). */
  searchError: z.string().nullable(),
  /** Cut off (token limit, or a paused turn): kept as an answer but flagged. */
  truncated: z.boolean(),
  /** Provider response body; stored as JSON, never contains keys. */
  raw: z.unknown(),
});
export type ProviderAnswer = z.infer<typeof providerAnswerSchema>;
export type AnswerCitation = z.infer<typeof answerCitationSchema>;

/** The parts of an AI SDK `generateText` result an adapter reads. */
export const modelResponseSchema = z.object({
  text: z.string(),
  /** The SDK's finish reason ("stop", "length", ...); absent in recordings made before it was kept. */
  finishReason: z.string().optional(),
  usage: z.object({
    inputTokens: count.optional(),
    outputTokens: count.optional(),
    inputTokenDetails: z.object({ cacheReadTokens: count.optional(), cacheWriteTokens: count.optional() }).loose().optional(),
  }).loose(),
  sources: z.array(z.object({ sourceType: z.string(), url: z.string().optional(), title: z.string().optional() }).loose()),
  body: z.unknown(),
});
export type ModelResponse = z.infer<typeof modelResponseSchema>;

/** A recorded answer fixture (written by scripts/record-answers.ts, never by hand). */
export const recordedAnswerSchema = z.object({
  recorded: z.object({
    provider: z.enum(PROVIDERS),
    modelId: z.string().min(1),
    recordedAt: z.iso.datetime(),
    prompt: z.string().min(1),
    script: z.string().min(1),
  }),
  response: modelResponseSchema,
});

// ─── Anthropic Messages body ──────────────────────────────────────────────

export const anthropicCitationSchema = z.object({
  type: z.literal("web_search_result_location"),
  url: z.string().min(1),
  title: z.string().nullish(),
  cited_text: z.string().nullish(),
});

export const anthropicBodySchema = z.object({
  stop_reason: z.string().nullish(),
  content: z.array(
    z.object({
      type: z.string(),
      citations: z.array(z.unknown()).nullish(),
      /** web_search_tool_result: a result list, or an error object. */
      content: z.unknown().optional(),
    }).loose(),
  ),
  usage: z.object({
    server_tool_use: z.object({ web_search_requests: count.optional() }).loose().nullish(),
  }).loose().optional(),
}).loose();

export const anthropicSearchErrorSchema = z.object({
  type: z.literal("web_search_tool_result_error"),
  error_code: z.string(),
});

// ─── OpenAI Responses body ────────────────────────────────────────────────

export const openaiUrlCitationSchema = z.object({
  type: z.literal("url_citation"),
  url: z.string().min(1),
  title: z.string().nullish(),
});

export const openaiBodySchema = z.object({
  status: z.string().optional(),
  output: z.array(
    z.object({
      type: z.string(),
      status: z.string().optional(),
      content: z.array(z.object({ type: z.string(), annotations: z.array(z.unknown()).optional() }).loose()).optional(),
    }).loose(),
  ),
  tool_usage: z.object({ web_search: z.object({ num_requests: count }).loose().optional() }).loose().nullish(),
}).loose();
