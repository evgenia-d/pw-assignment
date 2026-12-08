/**
 * Overview "Worth a look" (SPEC UI "Overview"): counts of facts worth opening, each a sentence that links
 * to a filtered tab. A fact is a claim group; its answers and prompts are the distinct ones with a claim
 * in it. A group with no claim mention left (its prompt was deleted) isn't counted: Claims doesn't show it. "Contradict linear.app" may be said only when every conflict was decided by the own site, since
 * a third-party page decides when the own site is silent.
 */
import type { GroupStatus } from "./claim-view";
import type { EvidenceTier } from "./evidence-vocab";

export interface LookGroup {
  id: string;
  status: GroupStatus;
  /** The tier whose pages decided the outcome; null when nobody spoke or the check failed. */
  decidingTier: EvidenceTier | null;
  needsUpdate: boolean;
}

export interface LookMention {
  answerId: string;
  promptId: string;
  groupId: string;
}

export interface WorthALook {
  conflicting: { facts: number; answers: number; prompts: number; allDecidedByOwnSite: boolean };
  inconclusive: { facts: number; answers: number };
  /** Facts on which own pages disagree. */
  needsUpdate: number;
  /** Facts whose check failed: no outcome, left out of the score. */
  couldntCheck: number;
}

export function worthALook(allGroups: readonly LookGroup[], mentions: readonly LookMention[]): WorthALook {
  const mentioned = new Set(mentions.map((m) => m.groupId));
  const groups = allGroups.filter((g) => mentioned.has(g.id));
  const withStatus = (status: GroupStatus) => groups.filter((g) => g.status === status);
  const mentionsOf = (ids: ReadonlySet<string>) => mentions.filter((m) => ids.has(m.groupId));

  const conflicting = withStatus("conflicting");
  const conflictMentions = mentionsOf(new Set(conflicting.map((g) => g.id)));
  const inconclusive = withStatus("inconclusive");
  const inconclusiveMentions = mentionsOf(new Set(inconclusive.map((g) => g.id)));

  return {
    conflicting: {
      facts: conflicting.length,
      answers: new Set(conflictMentions.map((m) => m.answerId)).size,
      prompts: new Set(conflictMentions.map((m) => m.promptId)).size,
      allDecidedByOwnSite: conflicting.length > 0 && conflicting.every((g) => g.decidingTier === "own"),
    },
    inconclusive: { facts: inconclusive.length, answers: new Set(inconclusiveMentions.map((m) => m.answerId)).size },
    needsUpdate: groups.filter((g) => g.needsUpdate).length,
    couldntCheck: withStatus("check_failed").length,
  };
}
