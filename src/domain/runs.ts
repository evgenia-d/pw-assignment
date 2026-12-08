/** Run and answer enums shared by the database schema and the API contract (one definition). */
export const PROVIDERS = ["anthropic", "openai", "perplexity"] as const;
export type Provider = (typeof PROVIDERS)[number];
/** Run now and Re-check. (Stretch "Retry failed answers" isn't built, so it has no trigger.) */
export const RUN_TRIGGERS = ["run", "recheck"] as const;
export const RUN_STATUSES = ["queued", "running", "succeeded", "failed", "interrupted"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];
/** Statuses of a run that has ended. */
export const FINISHED_RUN_STATUSES = ["succeeded", "failed", "interrupted"] as const satisfies readonly RunStatus[];
/** Ended without results: the header says so when one is newer than the run shown. */
export const FAILED_RUN_STATUSES = ["failed", "interrupted"] as const satisfies readonly RunStatus[];
/** Statuses that hold the one-active-run-per-project lock. */
export const ACTIVE_RUN_STATUSES = ["queued", "running"] as const;
export const RUN_STAGES = ["answers", "mentions", "extract", "group", "evidence", "judge", "outcomes"] as const;
export type RunStage = (typeof RUN_STAGES)[number];
export const ANSWER_STATUSES = ["queued", "running", "succeeded", "failed", "interrupted"] as const;
export type AnswerStatus = (typeof ANSWER_STATUSES)[number];
/** Answer statuses a cell can still leave (the run's catch and restart recovery finish these). */
export const UNFINISHED_ANSWER_STATUSES = ["queued", "running"] as const satisfies readonly AnswerStatus[];
/**
 * Stages a Re-check skips: it copies the latest run's answers instead of asking again (SPEC D2). Mentions are
 * recounted, not copied: the brand's names may have changed since, which clears its stored counts.
 */
export const RECHECK_SKIPPED_STAGES = ["answers"] as const satisfies readonly RunStage[];
