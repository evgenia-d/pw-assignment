/** Run and answer enums shared by the database schema and the API contract (one definition). */
export const PROVIDERS = ["anthropic", "openai", "perplexity"] as const;
export type Provider = (typeof PROVIDERS)[number];
export const RUN_TRIGGERS = ["run", "recheck", "retry"] as const;
export const RUN_STATUSES = ["queued", "running", "succeeded", "failed", "interrupted"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];
/** Statuses that hold the one-active-run-per-project lock. */
export const ACTIVE_RUN_STATUSES = ["queued", "running"] as const;
export const RUN_STAGES = ["answers", "mentions", "extract", "group", "evidence", "judge", "outcomes"] as const;
export type RunStage = (typeof RUN_STAGES)[number];
export const ANSWER_STATUSES = ["queued", "running", "succeeded", "failed", "interrupted"] as const;
export type AnswerStatus = (typeof ANSWER_STATUSES)[number];
/** Answer statuses a cell can still leave (the run's catch and restart recovery finish these). */
export const UNFINISHED_ANSWER_STATUSES = ["queued", "running"] as const satisfies readonly AnswerStatus[];
