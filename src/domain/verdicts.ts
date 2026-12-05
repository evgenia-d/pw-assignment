/**
 * Outcome and verdict vocabularies, shared by the schema (CHECK constraints) and the UI status map.
 * The rules that derive them from verified quotes are added here in Slice 6.
 */

/** Per claim group, computed in code from per-source verdicts. */
export const OUTCOMES = ["confirmed", "conflicting", "inconclusive"] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** Per source, derived in code from verified quote labels. */
export const VERDICTS = ["supports", "contradicts", "mixed", "nothing_relevant"] as const;
export type Verdict = (typeof VERDICTS)[number];

export const QUOTE_LABELS = ["supports", "contradicts", "related"] as const;
export type QuoteLabel = (typeof QUOTE_LABELS)[number];
