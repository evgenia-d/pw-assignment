/**
 * Outcome and verdict vocabularies (shared by the schema's CHECK constraints and the UI status map) and
 * the rules that derive them in code (SPEC Definitions: per-source verdict, outcome, Decided by, Needs
 * update). The model only labels quotes; no verdict exists without a verified quote.
 */
import type { EvidenceTier } from "./evidence-vocab";

/** Per claim group, computed in code from per-source verdicts. */
export const OUTCOMES = ["confirmed", "conflicting", "inconclusive"] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** Per source, derived in code from verified quote labels. */
export const VERDICTS = ["supports", "contradicts", "mixed", "nothing_relevant"] as const;
export type Verdict = (typeof VERDICTS)[number];

export const QUOTE_LABELS = ["supports", "contradicts", "related"] as const;
export type QuoteLabel = (typeof QUOTE_LABELS)[number];

/**
 * Supports = ≥1 supports, 0 contradicts · Contradicts = ≥1 contradicts, 0 supports · Mixed = both ·
 * Nothing relevant = only related or none. A condition the claim lacks ("Billed yearly") is a related
 * quote, so it doesn't break Supports.
 */
export function verdictFor(labels: readonly QuoteLabel[]): Verdict {
  const supports = labels.includes("supports");
  const contradicts = labels.includes("contradicts");
  if (supports && contradicts) return "mixed";
  if (supports) return "supports";
  if (contradicts) return "contradicts";
  return "nothing_relevant";
}

/** A page checked for a claim group. `verdict` null = the page was unavailable (not a verdict, excluded). */
export interface CheckedSource {
  tier: EvidenceTier;
  verdict: Verdict | null;
}

export interface OutcomeResult {
  outcome: Outcome;
  /** Confirmed by third-party pages because the own site is silent. */
  thirdPartyOnly: boolean;
  /** The own site decided, and a third-party page says the opposite (flag only; the outcome stands). */
  thirdPartyDisagrees: boolean;
  /** Own pages disagree: one supports, another contradicts or is mixed. */
  needsUpdate: boolean;
}

const supports = (s: CheckedSource) => s.verdict === "supports";
const against = (s: CheckedSource) => s.verdict === "contradicts" || s.verdict === "mixed";
const speaks = (s: CheckedSource) => supports(s) || against(s);

/**
 * The own site is silent and third-party pages say both: one supports the claim (Supports or Mixed) and
 * one is against it (Contradicts or Mixed; a lone Mixed page says both). No tier decides: there is no
 * authoritative page, and one stale blog shouldn't make the AI "wrong" (SPEC, settled 2026-12-06).
 */
export function thirdPartySplit(sources: readonly CheckedSource[]): boolean {
  if (sources.some((s) => s.tier === "own" && speaks(s))) return false;
  const third = sources.filter((s) => s.tier === "third_party");
  return third.some((s) => s.verdict === "supports" || s.verdict === "mixed") && third.some(against);
}

/**
 * The tier whose pages decide: the own site whenever any own page speaks, else third-party pages unless
 * they disagree among themselves. Null = nobody decides (nobody speaks, or a third-party split).
 */
export function decidingTier(sources: readonly CheckedSource[]): EvidenceTier | null {
  if (sources.some((s) => s.tier === "own" && speaks(s))) return "own";
  if (sources.some((s) => s.tier === "third_party" && speaks(s)) && !thirdPartySplit(sources)) return "third_party";
  return null;
}

/**
 * The group's outcome: the own site is authoritative; third-party pages decide only when the own site is
 * silent and they agree. Within the deciding tier, any Supports and no Contradicts/Mixed → Confirmed;
 * otherwise Conflicting (own pages that disagree are Conflicting + Needs update). Nobody decides →
 * Inconclusive.
 */
export function outcomeFor(sources: readonly CheckedSource[]): OutcomeResult {
  const tier = decidingTier(sources);
  if (tier === null) return { outcome: "inconclusive", thirdPartyOnly: false, thirdPartyDisagrees: false, needsUpdate: false };

  const deciding = sources.filter((s) => s.tier === tier);
  const outcome: Outcome = deciding.some(against) ? "conflicting" : "confirmed";
  return {
    outcome,
    thirdPartyOnly: tier === "third_party" && outcome === "confirmed",
    thirdPartyDisagrees: thirdPartyDisagreeing(sources, outcome).length > 0,
    needsUpdate: needsUpdate(sources).length > 0,
  };
}

/**
 * Third-party pages that say the opposite of what the own site decided (flag "third-party source
 * disagrees"; the outcome stands), in list order. Empty when the own site didn't decide, or when its
 * pages disagree among themselves (no own-site answer to dispute).
 */
export function thirdPartyDisagreeing<T extends CheckedSource>(sources: readonly T[], outcome: Outcome): T[] {
  if (outcome === "inconclusive" || decidingTier(sources) !== "own" || needsUpdate(sources).length > 0) return [];
  return sources.filter((s) => s.tier === "third_party" && (outcome === "confirmed" ? against(s) : supports(s)));
}

/**
 * The sources at the deciding tier whose verdict produced the outcome, in list order (the comparison uses
 * the first): Supports pages for Confirmed, Contradicts/Mixed pages for Conflicting. None for Inconclusive.
 */
export function decidedBy<T extends CheckedSource>(sources: readonly T[], outcome: Outcome): T[] {
  if (outcome === "inconclusive") return [];
  const tier = decidingTier(sources);
  const matches = outcome === "confirmed" ? supports : against;
  return sources.filter((s) => s.tier === tier && matches(s));
}

/**
 * Own pages that disagree on a claim (an own page Contradicts/Mixed what another own page Supports), in
 * list order; empty when they don't. Nothing tells us which page is right, so both sides are listed.
 */
export function needsUpdate<T extends CheckedSource>(sources: readonly T[]): T[] {
  const ownPages = sources.filter((s) => s.tier === "own");
  if (!ownPages.some(supports) || !ownPages.some(against)) return [];
  return ownPages.filter(speaks);
}

/**
 * The two sides of a Needs update, for display: own pages that agree with the AI answers (Supports) and
 * those that don't (Contradicts/Mixed), each in list order. Neither side is marked right.
 */
export function disagreeSides<T extends CheckedSource>(pages: readonly T[]): { agree: T[]; disagree: T[] } {
  return { agree: pages.filter(supports), disagree: pages.filter(against) };
}
