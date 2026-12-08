import "server-only";
import type { TokenUsage } from "@/domain/cost";
import { type FailureKind, MAX_RETRIES, backoffMs, isRetryable } from "@/domain/retry";
import { classifyError } from "./errors";

/** One attempt as written to the usage log. `usage` is null when the call failed (tokens unknown). */
export interface AttemptRecord {
  ok: boolean;
  usage: TokenUsage | null;
  errorKind: FailureKind | null;
  latencyMs: number;
}

export type CallResult<T> =
  | { ok: true; value: T; usage: TokenUsage; retries: number; latencyMs: number }
  | { ok: false; kind: FailureKind; message: string; retries: number; latencyMs: number };

export interface CallOptions<T> {
  /** One provider call. Must pass `signal` on and set the SDK's own retries to 0. */
  attempt: (signal: AbortSignal) => Promise<{ value: T; usage: TokenUsage }>;
  timeoutMs: number;
  /** Called after every attempt, ok or not, so each one gets a usage row. */
  onAttempt: (record: AttemptRecord) => void;
  sleep: (ms: number) => Promise<void>;
  /** Checked before every attempt: true stops with `run_ended` and no call (the run ended elsewhere). */
  shouldStop: () => boolean;
  /** Milliseconds, for latency only. */
  clock: () => number;
}

/**
 * Calls a provider with a timeout per attempt and the SPEC retry policy (2 retries with backoff on
 * 429/5xx/network; never on other 4xx, out-of-credits or timeout). Never throws for a provider error:
 * the caller gets a typed failure and stores it on the cell.
 */
export async function callWithRetry<T>(options: CallOptions<T>): Promise<CallResult<T>> {
  // The clock may be high-resolution; latencies are stored in INTEGER columns, so whole milliseconds.
  const since = (from: number) => Math.round(options.clock() - from);
  const started = options.clock();
  for (let retries = 0; ; retries++) {
    if (options.shouldStop()) {
      return { ok: false, kind: "run_ended", message: "Run ended", retries, latencyMs: since(started) };
    }
    const attemptStarted = options.clock();
    let outcome: { value: T; usage: TokenUsage } | undefined;
    let failure: ReturnType<typeof classifyError> | undefined;
    try {
      outcome = await options.attempt(AbortSignal.timeout(options.timeoutMs));
    } catch (error) {
      failure = classifyError(error);
    }
    // Recording happens outside the try: our own error (e.g. a db write) must not pass for a provider failure.
    const latencyMs = since(attemptStarted);
    if (outcome) {
      options.onAttempt({ ok: true, usage: outcome.usage, errorKind: null, latencyMs });
      return { ok: true, value: outcome.value, usage: outcome.usage, retries, latencyMs: since(started) };
    }
    const f = failure ?? { kind: "invalid_response" as const, message: "No result" };
    options.onAttempt({ ok: false, usage: null, errorKind: f.kind, latencyMs });
    const delay = isRetryable(f.kind) && retries < MAX_RETRIES ? backoffMs(retries + 1, f.retryAfterMs) : null;
    if (delay === null) {
      return { ok: false, kind: f.kind, message: f.message, retries, latencyMs: since(started) };
    }
    await options.sleep(delay);
  }
}
