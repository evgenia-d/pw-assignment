import "server-only";
import { z } from "zod";
import { PROVIDERS, type Provider } from "@/domain/runs";
import { MODEL_TIERS } from "@/server/config/models";

/** A key copied from .env.example as `KEY=` (or whitespace) means "not configured", not an empty key. */
const optionalKey = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().trim().optional(),
);

const envSchema = z.object({
  // Needed to run checks; optional at startup so a clone without keys still shows the recorded run.
  ANTHROPIC_API_KEY: optionalKey,
  OPENAI_API_KEY: optionalKey,
  PERPLEXITY_API_KEY: optionalKey,
  MODEL_TIER: z.enum(MODEL_TIERS).default("dev"),
  DATABASE_PATH: z.string().trim().min(1).default("data/promptwatch.db"),
});

export type Env = z.infer<typeof envSchema>;

/** Parses env vars. The error names the bad variables only, never their values (they may be keys). */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((issue) => issue.path.join(".")))];
    throw new Error(`Invalid environment variables: ${names.join(", ")}`);
  }
  return result.data;
}

/** The provider's API key, or undefined when it isn't configured. The one place keys map to providers. */
export function providerKey(env: Env, provider: Provider): string | undefined {
  const keys: Record<Provider, string | undefined> = {
    anthropic: env.ANTHROPIC_API_KEY,
    openai: env.OPENAI_API_KEY,
    perplexity: env.PERPLEXITY_API_KEY,
  };
  return keys[provider];
}

/** Providers with a key set; the others are "not configured" and get skipped. */
export function configuredProviders(env: Env): Provider[] {
  return PROVIDERS.filter((provider) => providerKey(env, provider) !== undefined);
}

export const env: Env = parseEnv(process.env);
