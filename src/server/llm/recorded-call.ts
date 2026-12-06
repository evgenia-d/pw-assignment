import "server-only";
import type { z } from "zod";
import { type TokenUsage, sumCosts } from "@/domain/cost";
import type { Db } from "@/server/db/client";
import { isRunLive } from "@/server/runs/live";
import { type UsageTarget, recordAttempt } from "@/server/usage";
import { type CallResult, callWithRetry } from "./call";

/** What a recorded call needs from the run (RunContext satisfies it). */
export interface RecordedCallDeps {
  db: Db;
  now: () => string;
  sleep: (ms: number) => Promise<void>;
  clock: () => number;
}

type Attempt<T> = (signal: AbortSignal) => Promise<{ value: T; usage: TokenUsage }>;

/** The call's result plus the cost of every attempt (null when any attempt's cost is unknown). */
export type RecordedResult<T> = CallResult<T> & { costMicros: number | null };

interface RecordedOptions<T> {
  attempt: Attempt<T>;
  timeoutMs: number;
}

interface ParsedOptions<T> {
  attempt: Attempt<unknown>;
  timeoutMs: number;
  /** The output schema from `src/contract/`. Invalid output gets one more call, then fails as invalid_response. */
  schema: z.ZodType<T>;
}

/**
 * One LLM call as every stage makes it: the SPEC retry policy (`callWithRetry`), a usage row per attempt,
 * and the summed cost. With `schema`, the output is parsed (never cast) and a schema failure is retried
 * once (backend rules: "invalid output → one retry, then a typed failure").
 */
export async function callRecorded<T>(
  deps: RecordedCallDeps,
  target: UsageTarget,
  options: RecordedOptions<T> | ParsedOptions<T>,
): Promise<RecordedResult<T>> {
  const costs: (number | null)[] = [];
  const call = <V>(attempt: Attempt<V>) =>
    callWithRetry<V>({
      attempt,
      timeoutMs: options.timeoutMs,
      onAttempt: (record) => costs.push(recordAttempt(deps.db, target, record, deps.now())),
      sleep: deps.sleep,
      // No paid attempt (first, retry or schema retry) for a run that ended elsewhere meanwhile.
      shouldStop: () => !isRunLive(deps.db, target.runId),
      clock: deps.clock,
    });

  if (!("schema" in options)) {
    const result = await call(options.attempt);
    return { ...result, costMicros: sumCosts(costs) };
  }

  let retries = 0;
  let latencyMs = 0;
  for (let schemaTry = 0; ; schemaTry++) {
    const result = await call(options.attempt);
    retries += result.retries + (schemaTry > 0 ? 1 : 0);
    latencyMs += result.latencyMs;
    if (!result.ok) return { ...result, retries, latencyMs, costMicros: sumCosts(costs) };
    const parsed = options.schema.safeParse(result.value);
    if (parsed.success) {
      return { ok: true, value: parsed.data, usage: result.usage, retries, latencyMs, costMicros: sumCosts(costs) };
    }
    if (schemaTry >= 1) {
      return { ok: false, kind: "invalid_response", message: "Model output didn't match the schema", retries, latencyMs, costMicros: sumCosts(costs) };
    }
  }
}
