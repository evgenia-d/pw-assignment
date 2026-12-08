import "server-only";
/**
 * Model ids per tier and the price table cost is computed from.
 * Money is integer micro-dollars: $1 = 1,000,000; "$4 per million tokens" = 4_000_000 per MTok.
 * Prices checked 2026-12-04 (SPEC "Open questions → Assumptions") and the Anthropic model table (cached 2026-11-03).
 */
import type { TokenPrice } from "@/domain/cost";
import type { Provider } from "@/domain/runs";

/** dev: cheap answer models for building; demo: the models of the recorded run. */
export const MODEL_TIERS = ["dev", "demo"] as const;
export type ModelTier = (typeof MODEL_TIERS)[number];
export type Effort = "low" | "medium" | "high";

export interface CheckModel {
  modelId: string;
  effort: Effort;
}

export interface ModelConfig {
  /** Answer model per provider: the "AI assistant" being tracked. */
  answers: Record<Provider, string>;
  extract: CheckModel;
  group: CheckModel;
  judge: CheckModel;
}

// Fact-check models don't change with the tier: the judge is the reviewed step.
const CHECK_MODELS = {
  extract: { modelId: "claude-sonnet-5-5", effort: "medium" },
  group: { modelId: "claude-sonnet-5-5", effort: "medium" },
  judge: { modelId: "claude-opus-5-5", effort: "high" },
} as const satisfies Pick<ModelConfig, "extract" | "group" | "judge">;

const TIERS: Record<ModelTier, ModelConfig> = {
  // ~$0.40 per run of 8 prompts × 3 providers.
  dev: {
    answers: { anthropic: "claude-haiku-5-5", openai: "gpt-6-luna", perplexity: "perplexity/sonar" },
    ...CHECK_MODELS,
  },
  // ~$2.60 per run; used for the recorded demo run.
  demo: {
    answers: { anthropic: "claude-opus-5-5", openai: "gpt-6.2-astra", perplexity: "perplexity/sonar" },
    ...CHECK_MODELS,
  },
};

export function modelsFor(tier: ModelTier): ModelConfig {
  return TIERS[tier];
}

const M = 1_000_000;

export const priceTable: {
  /** Per million tokens, in micro-dollars. `null` = not known yet (cost shown as unknown, never guessed). */
  models: Record<string, TokenPrice>;
  /** Per web-search call, in micro-dollars ($10 per 1,000 searches = 10,000). */
  searchPerCall: Record<Provider, number>;
} = {
  models: {
    // Anthropic: cache read $0.20 (Opus) / $0.10 (Sonnet) per the model table, i.e. 0.05 × input;
    // cache write (5 min) = 1.25 × input.
    "claude-opus-5-5": { inputPerMTok: 4 * M, outputPerMTok: 20 * M, cacheReadPerMTok: 200_000, cacheWritePerMTok: 5 * M },
    "claude-sonnet-5-5": { inputPerMTok: 2 * M, outputPerMTok: 10 * M, cacheReadPerMTok: 100_000, cacheWritePerMTok: 2_500_000 },
    // Prompts up to 100K tokens; longer prompts cost more ($0.50 / $2.50). Answers use ~15K.
    // Cache read unverified: 0.1 × input, which overstates if it's 0.05 × like Opus/Sonnet (answers don't cache).
    "claude-haiku-5-5": { inputPerMTok: 100_000, outputPerMTok: 500_000, cacheReadPerMTok: 10_000, cacheWritePerMTok: 125_000 },
    // OpenAI cached-input prices unverified: charged at the full input price (overstates, never understates).
    "gpt-6.2-astra": { inputPerMTok: 8 * M, outputPerMTok: 40 * M, cacheReadPerMTok: 8 * M, cacheWritePerMTok: 8 * M },
    "gpt-6-luna": { inputPerMTok: 100_000, outputPerMTok: 500_000, cacheReadPerMTok: 100_000, cacheWritePerMTok: 100_000 },
    // Token prices unknown until Spike A runs on Perplexity (no credits yet).
    "perplexity/sonar": { inputPerMTok: null, outputPerMTok: null, cacheReadPerMTok: null, cacheWritePerMTok: null },
  },
  searchPerCall: {
    anthropic: 10_000,
    openai: 10_000,
    perplexity: 2_500,
  },
};
