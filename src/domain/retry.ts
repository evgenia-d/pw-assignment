/**
 * Retry policy for provider calls (SPEC: 2 retries with backoff on 429/5xx/network, never on other 4xx;
 * an out-of-credits 429 fails at once; a 120s timeout fails the cell).
 */

export const FAILURE_KINDS = ["rate_limit", "quota", "server", "network", "timeout", "client", "invalid_response", "run_ended"] as const;
export type FailureKind = (typeof FAILURE_KINDS)[number];

export const MAX_RETRIES = 2;
const BASE_DELAY_MS = 2_000;
const MAX_RETRY_AFTER_MS = 60_000;

export function isRetryable(kind: FailureKind): boolean {
  return kind === "rate_limit" || kind === "server" || kind === "network";
}

/**
 * Delay before retry number `retry` (1-based): 2s, 4s. A provider's retry-after under a minute wins;
 * over a minute returns null (give up now: retrying after 2s/4s would only hit the limit again).
 */
export function backoffMs(retry: number, retryAfterMs?: number): number | null {
  if (retryAfterMs !== undefined && retryAfterMs >= 0) return retryAfterMs <= MAX_RETRY_AFTER_MS ? retryAfterMs : null;
  return BASE_DELAY_MS * 2 ** (retry - 1);
}
