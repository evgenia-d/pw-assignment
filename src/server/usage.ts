import "server-only";
import { type TokenUsage, type UsageStep, costMicros, failedAttemptCost } from "@/domain/cost";
import type { Provider } from "@/domain/runs";
import { priceTable } from "@/server/config/models";
import type { Db } from "@/server/db/client";
import { usage } from "@/server/db/schema";
import type { AttemptRecord } from "@/server/llm/call";

/** What one successful call cost, in micro-dollars (null = price unknown). The recorder scripts print it too. */
export function callCost(provider: Provider, modelId: string, tokens: TokenUsage): number | null {
  return costMicros(tokens, priceTable.models[modelId], priceTable.searchPerCall[provider]);
}

/** "cost $0.0123" for a recorder script's log line ("cost unknown" without a price). */
export function costLabel(micros: number | null): string {
  return micros === null ? "cost unknown" : `cost $${(micros / 1_000_000).toFixed(4)}`;
}

export interface UsageTarget {
  runId: string;
  answerId?: string;
  groupId?: string;
  step: UsageStep;
  provider: Provider;
  modelId: string;
}

/**
 * Writes the usage row for one LLM attempt (ok or failed) and returns its cost in micro-dollars,
 * null when unknown. Every LLM stage records its attempts through here.
 */
export function recordAttempt(db: Db, target: UsageTarget, attempt: AttemptRecord, createdAt: string): number | null {
  const cost = attempt.usage
    ? callCost(target.provider, target.modelId, attempt.usage)
    : attempt.errorKind
      ? failedAttemptCost(attempt.errorKind)
      : null;
  db.insert(usage)
    .values({
      ...target,
      inputTokens: attempt.usage?.inputTokens ?? 0,
      outputTokens: attempt.usage?.outputTokens ?? 0,
      cacheReadTokens: attempt.usage?.cacheReadTokens ?? 0,
      cacheWriteTokens: attempt.usage?.cacheWriteTokens ?? 0,
      searches: attempt.usage ? attempt.usage.searches : null,
      costMicros: cost,
      ok: attempt.ok,
      errorType: attempt.errorKind,
      latencyMs: attempt.latencyMs,
      createdAt,
    })
    .run();
  return cost;
}
