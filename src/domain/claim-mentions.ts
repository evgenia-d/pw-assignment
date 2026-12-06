/** Claim mentions: the unit of counting and scoring (SPEC Definitions: a distinct (answer, claim group) pair). */
import type { Provider } from "./runs";

export interface MentionCounts {
  /** Distinct answers stating the claim (claim mentions). */
  total: number;
  byProvider: Partial<Record<Provider, number>>;
}

/** A group's count: distinct answers among its claims, with a per-model breakdown (SPEC "Grouping"). */
export function mentionCounts(members: readonly { answerId: string; provider: Provider }[]): MentionCounts {
  const seen = new Set<string>();
  const byProvider: Partial<Record<Provider, number>> = {};
  for (const m of members) {
    if (seen.has(m.answerId)) continue;
    seen.add(m.answerId);
    byProvider[m.provider] = (byProvider[m.provider] ?? 0) + 1;
  }
  return { total: seen.size, byProvider };
}
