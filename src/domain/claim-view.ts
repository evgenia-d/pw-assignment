/**
 * What the Claims tab may show for a claim group, derived from stored rows at read time. Quotes are
 * re-verified against the stored page text (hard rule: nothing is shown unless it verifies), and every
 * verdict, outcome and "Decided by" is derived in code from the quotes that pass.
 */
import type { CheckStatus } from "./claims";
import type { EvidenceTier } from "./evidence-vocab";
import { OUTCOMES, type QuoteLabel, type Verdict, decidedBy, decidingTier, needsUpdate, outcomeFor, thirdPartyDisagreeing, thirdPartySplit, verdictFor } from "./verdicts";

export interface StoredQuote {
  id: string;
  text: string;
  label: QuoteLabel;
  start: number;
  end: number;
}

export interface StoredSource {
  id: string;
  tier: EvidenceTier;
  /** Null = the page was unavailable. */
  verdict: Verdict | null;
  sourceValue: string | null;
  rationale: string | null;
  quotes: StoredQuote[];
}

/** True when the quote's offsets slice exactly its text out of the page text. */
export function quoteOnPage(pageText: string, q: { text: string; start: number; end: number }): boolean {
  return q.start >= 0 && q.end <= pageText.length && pageText.slice(q.start, q.end) === q.text;
}

export interface VerifiedSource {
  verdict: Verdict | null;
  sourceValue: string | null;
  rationale: string | null;
  quotes: StoredQuote[];
  /** Stored quotes that failed the read-time check (logged; should always be 0). */
  dropped: number;
}

/**
 * A stored source as it may be shown: quotes kept only where `pageText.slice(start, end) === text`; the
 * verdict re-derived from their labels; the source value kept only inside a kept quote; the rationale
 * only when a quote kept. A page with no text (unavailable) has no verdict.
 */
export function verifyStoredSource(source: StoredSource, pageText: string | null): VerifiedSource {
  if (pageText === null) return { verdict: null, sourceValue: null, rationale: null, quotes: [], dropped: source.quotes.length };
  const quotes = source.quotes.filter((q) => quoteOnPage(pageText, q));
  const sv = source.sourceValue;
  return {
    verdict: verdictFor(quotes.map((q) => q.label)),
    sourceValue: sv !== null && sv !== "" && quotes.some((q) => q.text.includes(sv)) ? sv : null,
    rationale: quotes.length > 0 ? source.rationale : null,
    quotes,
    dropped: source.quotes.length - quotes.length,
  };
}

/** A group as shown: its outcome, or "check_failed" when the judge failed ("Couldn't check"; not an outcome). */
export const GROUP_STATUSES = [...OUTCOMES, "check_failed"] as const;
export type GroupStatus = (typeof GROUP_STATUSES)[number];

export interface GroupVerdicts {
  status: GroupStatus;
  thirdPartyOnly: boolean;
  thirdPartyDisagrees: boolean;
  needsUpdate: boolean;
  /** Inconclusive because the own site is silent and third-party pages disagree among themselves. */
  sourcesDisagree: boolean;
  /** The tier whose pages decided the outcome; null when nobody spoke or the check failed. */
  decidingTier: EvidenceTier | null;
  /** Source ids under "Decided by", in list order. */
  decidedBy: string[];
  /** Own-page source ids that disagree ("Your pages disagree"), in list order. */
  pagesDisagree: string[];
  /** Third-party source ids that say the opposite of the own site's decision. */
  thirdPartyDisagreeing: string[];
}

/** A group's status and deciding pages from its (verified) sources. A group not checked is "Couldn't check". */
export function groupVerdicts(checkStatus: CheckStatus, sources: readonly { id: string; tier: EvidenceTier; verdict: Verdict | null }[]): GroupVerdicts {
  if (checkStatus !== "checked") {
    return { status: "check_failed", thirdPartyOnly: false, thirdPartyDisagrees: false, needsUpdate: false, sourcesDisagree: false, decidingTier: null, decidedBy: [], pagesDisagree: [], thirdPartyDisagreeing: [] };
  }
  const result = outcomeFor(sources);
  return {
    status: result.outcome,
    thirdPartyOnly: result.thirdPartyOnly,
    thirdPartyDisagrees: result.thirdPartyDisagrees,
    needsUpdate: result.needsUpdate,
    sourcesDisagree: thirdPartySplit(sources),
    decidingTier: decidingTier(sources),
    decidedBy: decidedBy(sources, result.outcome).map((s) => s.id),
    pagesDisagree: needsUpdate(sources).map((s) => s.id),
    thirdPartyDisagreeing: thirdPartyDisagreeing(sources, result.outcome).map((s) => s.id),
  };
}
