import "server-only";
import { setTimeout as sleep } from "node:timers/promises";
import { modelsFor } from "./config/models";
import { getDb } from "./db/client";
import { env } from "./env";
import { createLivePageFetcher } from "./fetch/fetch-page";
import { createAnthropicCheckLlm } from "./llm/check-model";
import { DEFAULT_STAGES } from "./pipeline";
import { createAnswerProviders } from "./providers";
import type { RunContext } from "./runs/context";

/** SPEC: 120s per answer call. */
const ANSWER_TIMEOUT_MS = 120_000;

const g = globalThis as typeof globalThis & { __promptwatchRunContext?: RunContext };

/** The process-wide run context (real db, real providers, real clock); on globalThis like the db. Tests set their own. */
export function getRunContext(): RunContext {
  g.__promptwatchRunContext ??= {
    db: getDb(),
    providers: createAnswerProviders(env, modelsFor(env.MODEL_TIER)),
    tier: env.MODEL_TIER,
    checkLlm: createAnthropicCheckLlm(env.ANTHROPIC_API_KEY),
    openPageFetcher: createLivePageFetcher,
    now: () => new Date().toISOString(),
    clock: () => performance.now(),
    sleep: (ms) => sleep(ms),
    answerTimeoutMs: ANSWER_TIMEOUT_MS,
    stages: DEFAULT_STAGES,
  };
  return g.__promptwatchRunContext;
}
