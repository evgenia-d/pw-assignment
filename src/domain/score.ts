/**
 * Accuracy score (SPEC Definitions): confirmed claim mentions ÷ checked claim mentions, overall and per
 * model. A claim mention is a distinct (answer, claim group) pair; "checked" = its group has an outcome,
 * so Inconclusive is in the denominator and Check failed (no outcome) is not. Nothing checked → no score
 * (shown "—"), never 0. Third-party-only Confirmed counts in full; how many confirmed mentions rest only on
 * third-party pages is counted beside the score so the card can say so.
 */
import type { Provider } from "./runs";
import type { Outcome } from "./verdicts";

export interface ScoredMention {
  answerId: string;
  groupId: string;
  provider: Provider;
  /** Null = the group's check failed (or hasn't run): not checked. */
  outcome: Outcome | null;
  /** Confirmed by third-party pages alone (the own site said nothing relevant). */
  thirdPartyOnly: boolean;
}

export interface Accuracy {
  confirmed: number;
  /** Of `confirmed`, the mentions whose group rests only on third-party pages. */
  confirmedThirdPartyOnly: number;
  conflicting: number;
  inconclusive: number;
  checked: number;
  /** confirmed ÷ checked, 0–1; null when checked is 0. */
  score: number | null;
}

export interface AccuracyReport {
  overall: Accuracy;
  /** One entry per provider passed in, in that order. */
  byProvider: { provider: Provider; accuracy: Accuracy }[];
}

function tally(mentions: readonly ScoredMention[]): Accuracy {
  const counts = { confirmed: 0, conflicting: 0, inconclusive: 0 };
  let confirmedThirdPartyOnly = 0;
  for (const m of mentions) {
    if (m.outcome !== null) counts[m.outcome]++;
    if (m.outcome === "confirmed" && m.thirdPartyOnly) confirmedThirdPartyOnly++;
  }
  const checked = counts.confirmed + counts.conflicting + counts.inconclusive;
  return { ...counts, confirmedThirdPartyOnly, checked, score: checked === 0 ? null : counts.confirmed / checked };
}

export function accuracy(mentions: readonly ScoredMention[], providers: readonly Provider[]): AccuracyReport {
  const seen = new Set<string>();
  const distinct = mentions.filter((m) => {
    const key = JSON.stringify([m.answerId, m.groupId]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return {
    overall: tally(distinct),
    byProvider: providers.map((provider) => ({ provider, accuracy: tally(distinct.filter((m) => m.provider === provider)) })),
  };
}
