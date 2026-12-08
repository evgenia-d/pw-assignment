import type { FailureKind } from "./retry";

/**
 * Cost of one LLM call in integer micro-dollars ($1 = 1,000,000).
 * Prices are micro-dollars per million tokens, so tokens × price is an exact integer; the products are
 * summed as integers and divided (and rounded) once. Unknown stays unknown: a used token type or a
 * search with no price, or an unknown search count, gives null, never 0.
 */

/** The pipeline step an LLM call (and its usage row) belongs to. */
export const USAGE_STEPS = ["answer", "extract", "group", "judge"] as const;
export type UsageStep = (typeof USAGE_STEPS)[number];

export interface TokenUsage {
  /** All input tokens, including cache reads and writes (as the AI SDK reports them). */
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  /** Web searches billed per call; null = not reported by the provider. */
  searches: number | null;
}

export interface TokenPrice {
  inputPerMTok: number | null;
  outputPerMTok: number | null;
  cacheReadPerMTok: number | null;
  cacheWritePerMTok: number | null;
}

export function costMicros(usage: TokenUsage, price: TokenPrice | undefined, searchPerCall: number | null): number | null {
  const uncached = Math.max(0, usage.inputTokens - usage.cacheReadTokens - usage.cacheWriteTokens);
  const parts: [number, number | null | undefined][] = [
    [uncached, price?.inputPerMTok],
    [usage.outputTokens, price?.outputPerMTok],
    [usage.cacheReadTokens, price?.cacheReadPerMTok],
    [usage.cacheWriteTokens, price?.cacheWritePerMTok],
  ];

  let tokenProduct = 0;
  for (const [tokens, perMTok] of parts) {
    if (tokens === 0) continue;
    if (perMTok == null) return null;
    tokenProduct += tokens * perMTok;
  }

  if (usage.searches === null) return null;
  let searchCost = 0;
  if (usage.searches > 0) {
    if (searchPerCall === null) return null;
    searchCost = usage.searches * searchPerCall;
  }
  return Math.round(tokenProduct / 1_000_000) + searchCost;
}

/**
 * An error response from the provider (refused 4xx, out of credits, 429, 5xx) is known to be free.
 * A timeout, a network drop or a response we couldn't process may have been billed: unknown.
 */
export function failedAttemptCost(kind: FailureKind): number | null {
  return kind === "run_ended" || kind === "client" || kind === "quota" || kind === "rate_limit" || kind === "server" ? 0 : null;
}

/** Total of several calls; unknown if any part is unknown (never a partial sum shown as the total). */
export function sumCosts(costs: readonly (number | null)[]): number | null {
  let total = 0;
  for (const c of costs) {
    if (c === null) return null;
    total += c;
  }
  return total;
}

export interface StageCosts {
  answer: number | null;
  extract: number | null;
  group: number | null;
  judge: number | null;
  total: number | null;
  /** (extract + group + judge) ÷ claim groups checked, rounded; null when none was checked or a cost is unknown. */
  perGroupChecked: number | null;
}

/**
 * The denominator of "fact-check $ per claim checked": the claim groups the judge was called for, whether
 * the check then succeeded or failed (their calls are in the cost). A group with no readable page made no
 * call; counting it would make the average look cheaper than it was.
 */
export function groupsJudged(rows: readonly { step: UsageStep; groupId: string | null }[]): number {
  return new Set(rows.flatMap((r) => (r.step === "judge" && r.groupId !== null ? [r.groupId] : []))).size;
}

/**
 * Cost per check (SPEC Definitions): one run's usage rows split by stage, plus the average fact-check
 * cost per claim group checked. A stage with an unknown call is unknown, and so is every sum it's in.
 */
export function costByStage(rows: readonly { step: UsageStep; costMicros: number | null }[], groupsChecked: number): StageCosts {
  const stage = (step: UsageStep) => sumCosts(rows.filter((r) => r.step === step).map((r) => r.costMicros));
  const [answer, extract, group, judge] = [stage("answer"), stage("extract"), stage("group"), stage("judge")];
  const factCheck = sumCosts([extract, group, judge]);
  return {
    answer,
    extract,
    group,
    judge,
    total: sumCosts([answer, factCheck]),
    perGroupChecked: factCheck === null || groupsChecked === 0 ? null : Math.round(factCheck / groupsChecked),
  };
}
