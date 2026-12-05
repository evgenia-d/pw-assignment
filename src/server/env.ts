import "server-only";
import { z } from "zod";
import { PROVIDERS } from "./db/schema";

type Provider = (typeof PROVIDERS)[number];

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
  MODEL_TIER: z.enum(["dev", "demo"]).default("dev"),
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

/** Providers with a key set; the others are "not configured" and get skipped. */
export function configuredProviders(env: Env): Provider[] {
  const keys: Record<Provider, string | undefined> = {
    anthropic: env.ANTHROPIC_API_KEY,
    openai: env.OPENAI_API_KEY,
    perplexity: env.PERPLEXITY_API_KEY,
  };
  return PROVIDERS.filter((provider) => keys[provider] !== undefined);
}

export const env: Env = parseEnv(process.env);
