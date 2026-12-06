/**
 * Visibility (SPEC Definitions): per model and entity, successful answers in the run that mention the
 * entity ÷ successful answers. "All models" sums both sides across models. Unprompted visibility counts,
 * per entity, only answers to prompts whose text doesn't name that entity. Failed answers are in no
 * denominator, so an outage can't fake low visibility; an empty denominator is shown "—", never 0%.
 */
import type { Provider } from "./runs";

export const VISIBILITY_MODES = ["all", "unprompted"] as const;
export type VisibilityMode = (typeof VISIBILITY_MODES)[number];

export interface Share {
  mentioned: number;
  total: number;
}

export interface VisibilityAnswer {
  provider: Provider;
  succeeded: boolean;
  /**
   * Mention count per entity id. An entity without an entry wasn't scanned for in this answer (it was
   * added after the run), so the answer is in neither side of that entity's share.
   */
  mentionCounts: ReadonlyMap<string, number>;
  /** Entity ids the prompt as asked names (same matcher, run on the prompt text). */
  promptNames: ReadonlySet<string>;
}

export interface VisibilityRow {
  entityId: string;
  allModels: Share;
  /** One cell per provider passed in, in that order. */
  byProvider: { provider: Provider; share: Share }[];
}

export interface VisibilitySet {
  /** Sorted by All-models share, highest first; ties keep entity order; empty shares last. */
  rows: VisibilityRow[];
  /** Successful answers (in this set's prompts) that don't mention the brand. */
  brandMissing: number;
}

export interface VisibilityInput {
  brandId: string;
  /** Brand and competitors in their configured order. */
  entityIds: readonly string[];
  providers: readonly Provider[];
  answers: readonly VisibilityAnswer[];
}

/** Whether the answer counts toward the entity's share in this mode. */
function counts(answer: VisibilityAnswer, entityId: string, mode: VisibilityMode): boolean {
  if (!answer.succeeded || !answer.mentionCounts.has(entityId)) return false;
  return mode === "all" || !answer.promptNames.has(entityId);
}

function share(answers: readonly VisibilityAnswer[], entityId: string): Share {
  return {
    mentioned: answers.filter((a) => (a.mentionCounts.get(entityId) ?? 0) > 0).length,
    total: answers.length,
  };
}

export function sharePercent(s: Share): number | null {
  return s.total === 0 ? null : Math.round((s.mentioned / s.total) * 100);
}

/** "x/n (p%)", or "—" when there is nothing to divide by. */
export function formatShare(s: Share): string {
  const p = sharePercent(s);
  return p === null ? "—" : `${s.mentioned}/${s.total} (${p}%)`;
}

export function visibility(input: VisibilityInput, mode: VisibilityMode): VisibilitySet {
  const rows = input.entityIds.map((entityId): VisibilityRow => {
    const counted = input.answers.filter((a) => counts(a, entityId, mode));
    return {
      entityId,
      allModels: share(counted, entityId),
      byProvider: input.providers.map((provider) => ({ provider, share: share(counted.filter((a) => a.provider === provider), entityId) })),
    };
  });

  // Array.prototype.sort is stable, so equal shares keep entity order (brand first).
  const rank = (r: VisibilityRow) => (r.allModels.total === 0 ? -1 : r.allModels.mentioned / r.allModels.total);
  rows.sort((a, b) => rank(b) - rank(a));

  const brandCounted = input.answers.filter((a) => counts(a, input.brandId, mode));
  return { rows, brandMissing: brandCounted.filter((a) => (a.mentionCounts.get(input.brandId) ?? 0) === 0).length };
}
