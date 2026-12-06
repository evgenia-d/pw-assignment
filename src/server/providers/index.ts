import "server-only";
import type { ModelConfig } from "@/server/config/models";
import type { Provider } from "@/domain/runs";
import { type Env, configuredProviders, providerKey } from "@/server/env";
import { createAnthropicAdapter } from "./anthropic";
import { createOpenAIAdapter } from "./openai";
import { createPerplexityAdapter } from "./perplexity";
import { toAnswerProvider } from "./shared";
import type { AnswerProvider, ProviderAdapter } from "./types";

const FACTORIES: Record<Provider, (apiKey: string, modelId: string) => ProviderAdapter> = {
  anthropic: createAnthropicAdapter,
  openai: createOpenAIAdapter,
  perplexity: createPerplexityAdapter,
};

/** One adapter per configured provider (see `configuredProviders`); a missing key means "not configured", never an error. */
export function createAdapters(env: Env, models: ModelConfig): ProviderAdapter[] {
  return configuredProviders(env).flatMap((provider) => {
    const key = providerKey(env, provider);
    return key ? [FACTORIES[provider](key, models.answers[provider])] : [];
  });
}

export function createAnswerProviders(env: Env, models: ModelConfig): AnswerProvider[] {
  return createAdapters(env, models).map(toAnswerProvider);
}

export type { AnswerProvider, ProviderAdapter } from "./types";
