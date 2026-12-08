/**
 * Timeouts per LLM call (SPEC "Providers and runs": answers and extraction 120 s, grouping and judging 180 s).
 * One place, so tuning one or adding a stage doesn't add another local constant. Page fetches have their
 * own limits in domain/evidence-vocab.ts.
 */
export const ANSWER_TIMEOUT_MS = 120_000;
export const EXTRACT_TIMEOUT_MS = 120_000;
export const GROUP_TIMEOUT_MS = 180_000;
export const JUDGE_TIMEOUT_MS = 180_000;
