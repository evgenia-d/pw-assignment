import "server-only";
import type { RunStage } from "@/domain/runs";
import type { ModelTier } from "@/server/config/models";
import type { Db } from "@/server/db/client";
import type { PageFetcher } from "@/server/fetch/fetch-page";
import type { CheckLlm } from "@/server/llm/check-model";
import type { AnswerProvider } from "@/server/providers";

/** SPEC: 120s per answer call. */
export const ANSWER_TIMEOUT_MS = 120_000;

/** Everything a run needs from the outside world, passed in so tests use fakes. */
export interface RunContext {
  db: Db;
  /** Configured answer providers (one per key set). */
  providers: AnswerProvider[];
  tier: ModelTier;
  /** The fact-check model client (extraction, grouping, judging). */
  checkLlm: CheckLlm;
  /**
   * A page fetcher for one check (its robots.txt cache lives as long as it does). Every page fetch goes
   * through it: SSRF guard, robots.txt, 15s, 2MB, HTML only.
   */
  openPageFetcher: () => PageFetcher;
  /** ISO UTC timestamp for rows. */
  now: () => string;
  /** Milliseconds, for latency. */
  clock: () => number;
  sleep: (ms: number) => Promise<void>;
  /** SPEC: 120s per answer call. */
  answerTimeoutMs: number;
  /** Pipeline stages in order (DEFAULT_STAGES in production; tests pass their own). */
  stages: readonly PipelineStage[];
}

/**
 * What a stage tells the runner: go on, or end the run as failed with a message for the run row (a
 * finished run with nothing usable must not become the "latest run" that feeds metrics).
 */
export interface StageResult {
  failRun: string | null;
}

export const NEXT_STAGE: StageResult = { failRun: null };

/** One stage of a run. Later slices append stages; each replaces its own rows for the run. */
export interface PipelineStage {
  name: RunStage;
  run: (ctx: RunContext, runId: string) => Promise<StageResult>;
}
