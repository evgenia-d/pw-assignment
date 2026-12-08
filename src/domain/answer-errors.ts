/**
 * An answer's `error_type`: why it failed (a failure kind, or one of our own), or a warning on a succeeded
 * answer. Rows store a fixed message per type: provider error text can echo request details (a masked key),
 * so it goes to the log only, never to the database or the seed file.
 */
import { FAILURE_KINDS } from "./retry";
import type { AnswerStatus } from "./runs";

export const ANSWER_FAILURE_TYPES = [...FAILURE_KINDS, "store_failed", "run_failed", "interrupted"] as const;
export const ANSWER_WARNING_TYPES = ["unreadable_body", "truncated", "web_search_error"] as const;
export const ANSWER_ERROR_TYPES = [...ANSWER_FAILURE_TYPES, ...ANSWER_WARNING_TYPES] as const;
export type AnswerFailureType = (typeof ANSWER_FAILURE_TYPES)[number];
export type AnswerWarningType = (typeof ANSWER_WARNING_TYPES)[number];
export type AnswerErrorType = (typeof ANSWER_ERROR_TYPES)[number];

/** The stored message, and the short label the UI shows ("Failed · Rate limited"). */
export const ANSWER_ERROR_MESSAGES = {
  rate_limit: "Rate limited",
  quota: "Out of credits",
  server: "Provider error",
  network: "Network error",
  timeout: "Timed out",
  client: "Request refused",
  invalid_response: "Unreadable response",
  run_ended: "Run ended",
  store_failed: "Couldn't store the answer",
  run_failed: "Run failed: internal error",
  interrupted: "Interrupted",
  unreadable_body: "Couldn't read sources from the response",
  truncated: "Answer cut off at the token limit",
  web_search_error: "Web search failed",
} as const satisfies Record<AnswerErrorType, string>;

/**
 * The warning stored on a succeeded answer. One type (an unreadable body first: its citations and search
 * count are unknown, so it matters most), and every warning in the message.
 */
export function answerWarning(w: { unreadable: boolean; truncated: boolean; searchFailed: boolean }): { errorType: AnswerWarningType | null; errorMessage: string | null } {
  const types = ANSWER_WARNING_TYPES.filter((t) => (t === "unreadable_body" ? w.unreadable : t === "truncated" ? w.truncated : w.searchFailed && !w.unreadable));
  const first = types[0];
  return first === undefined ? { errorType: null, errorMessage: null } : { errorType: first, errorMessage: types.map((t) => ANSWER_ERROR_MESSAGES[t]).join("; ") };
}

const FIXED_MESSAGES: ReadonlySet<string> = new Set(Object.values(ANSWER_ERROR_MESSAGES));

/**
 * The message a Re-check stores on a copied answer: the copied one when it is made only of fixed messages
 * (a succeeded answer's warning list), else the fixed message for its type. Rows written before messages
 * were fixed can hold provider error text, which must not travel into a new run (or the seed).
 */
export function copiedErrorMessage(errorType: AnswerErrorType | null, message: string | null): string | null {
  if (errorType === null) return null;
  if (message !== null && message.split("; ").every((m) => FIXED_MESSAGES.has(m))) return message;
  return ANSWER_ERROR_MESSAGES[errorType];
}

const WARNING_BY_MESSAGE: ReadonlyMap<string, AnswerWarningType> = new Map(ANSWER_WARNING_TYPES.map((t) => [ANSWER_ERROR_MESSAGES[t], t]));

/**
 * Every warning on a succeeded answer, read back from its stored message (the row keeps one type, and the
 * message lists them all). A message that isn't a list of fixed warnings (an older row) gives its type only.
 */
export function answerWarnings(status: AnswerStatus, errorType: AnswerErrorType | null, errorMessage: string | null): AnswerWarningType[] {
  if (status !== "succeeded" || errorType === null) return [];
  const listed = (errorMessage ?? "").split("; ").map((m) => WARNING_BY_MESSAGE.get(m));
  if (listed.length > 0 && listed.every((t) => t !== undefined)) return [...new Set(listed)];
  return isWarning(errorType) ? [errorType] : [];
}

function isWarning(t: AnswerErrorType): t is AnswerWarningType {
  return (ANSWER_WARNING_TYPES as readonly AnswerErrorType[]).includes(t);
}
