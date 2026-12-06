import "server-only";
import type { RunStage } from "@/domain/runs";
import type { ModelTier } from "@/server/config/models";
import type { Db } from "@/server/db/client";
import type { AnswerProvider } from "@/server/providers";

/** Everything a run needs from the outside world, passed in so tests use fakes. */
export interface RunContext {
  db: Db;
  /** Configured answer providers (one per key set). */
  providers: AnswerProvider[];
  tier: ModelTier;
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

/** One stage of a run. Later slices append stages; each replaces its own rows for the run. */
export interface PipelineStage {
  name: RunStage;
  run: (ctx: RunContext, runId: string) => Promise<void>;
}
