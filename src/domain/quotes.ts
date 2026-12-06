/**
 * Judge quotes (SPEC "Quotes"): a quote is kept only if it is an exact, case-sensitive substring of the
 * stored page text after the shared normalization, 20–400 chars, at most 3 per page. The stored quote is
 * the page's own text (`pageText.slice(start, end)`), never the model's copy. A source value is kept only
 * if it sits inside one of the kept quotes.
 */
import { type QuoteLabel, type Verdict, verdictFor } from "./verdicts";
import { findExact } from "./verify";

/** SPEC: a contiguous span of 20–400 chars (a full sentence or table row; blocks "$10" alone). */
export const MIN_QUOTE_CHARS = 20;
export const MAX_QUOTE_CHARS = 400;
/** SPEC: max 3 quotes per claim per page. */
export const MAX_QUOTES_PER_SOURCE = 3;

/** A quote as the judge returned it. */
export interface CandidateQuote {
  text: string;
  label: QuoteLabel;
}

/** A quote found in the page: `text === pageText.slice(start, end)`. */
export interface VerifiedQuote {
  text: string;
  label: QuoteLabel;
  start: number;
  end: number;
}

export const QUOTE_FAILURES = ["not_found", "too_short", "too_long"] as const;
export type QuoteFailure = (typeof QUOTE_FAILURES)[number];

export interface FailedQuote extends CandidateQuote {
  reason: QuoteFailure;
}

/**
 * Each candidate located in the page. Length is measured on the page's text (what would be stored), so a
 * quote can't pass by adding whitespace. A repeat of an already kept span is skipped.
 */
export function verifyQuotes(pageText: string, candidates: readonly CandidateQuote[]): { verified: VerifiedQuote[]; failed: FailedQuote[] } {
  const verified: VerifiedQuote[] = [];
  const failed: FailedQuote[] = [];
  for (const c of candidates) {
    const at = findExact(pageText, c.text);
    if (!at) {
      failed.push({ ...c, reason: "not_found" });
      continue;
    }
    const text = pageText.slice(at.start, at.end);
    if (text.length < MIN_QUOTE_CHARS || text.length > MAX_QUOTE_CHARS) {
      failed.push({ ...c, reason: text.length < MIN_QUOTE_CHARS ? "too_short" : "too_long" });
      continue;
    }
    if (verified.some((v) => v.start === at.start && v.end === at.end)) continue;
    verified.push({ text, label: c.label, start: at.start, end: at.end });
  }
  return { verified, failed };
}

/** One judge pass's output for one page. `sourceValues`: candidates in preference order. */
export interface JudgePass {
  quotes: readonly CandidateQuote[];
  sourceValues: readonly (string | null)[];
}

export interface JudgedSource {
  verdict: Verdict;
  quotes: VerifiedQuote[];
  /** The page's own text for the value, from inside one of `quotes`; null when none verified. */
  sourceValue: string | null;
  /** Quotes the judge gave that never verified, after the retry. */
  dropped: number;
}

/**
 * Up to 3, chosen so the cap never changes the verdict: the first supporting and the first contradicting
 * quote, then the other decisive ones, then related ones (in the judge's order within each tier).
 */
function capQuotes(quotes: readonly VerifiedQuote[]): VerifiedQuote[] {
  const firstOf = (label: QuoteLabel) => quotes.find((q) => q.label === label);
  const picked: VerifiedQuote[] = [];
  const add = (q: VerifiedQuote | undefined) => {
    if (q && !picked.includes(q)) picked.push(q);
  };
  add(firstOf("supports"));
  add(firstOf("contradicts"));
  for (const q of quotes) if (q.label !== "related") add(q);
  for (const q of quotes) add(q);
  return picked.slice(0, MAX_QUOTES_PER_SOURCE);
}

function verifySourceValue(candidates: readonly (string | null)[], quotes: readonly VerifiedQuote[]): string | null {
  for (const value of candidates) {
    if (value === null) continue;
    for (const q of quotes) {
      const at = findExact(q.text, value);
      if (at) return q.text.slice(at.start, at.end);
    }
  }
  return null;
}

/**
 * One page's result for one claim: the first pass's verified quotes plus any the retry recovered, capped,
 * the verdict from their labels, and the source value checked against them. `retry` is null when no retry
 * was made or it failed. Dropped = first-pass failures the retry didn't make up for with a new quote.
 */
export function judgeSource(pageText: string, first: JudgePass, retry: JudgePass | null): JudgedSource {
  const firstPass = verifyQuotes(pageText, first.quotes);
  const all = [...firstPass.verified];
  let recovered = 0;
  if (retry) {
    for (const q of verifyQuotes(pageText, retry.quotes).verified) {
      if (all.some((v) => v.start === q.start && v.end === q.end)) continue;
      all.push(q);
      recovered++;
    }
  }
  const quotes = capQuotes(all);
  return {
    verdict: verdictFor(quotes.map((q) => q.label)),
    quotes,
    sourceValue: verifySourceValue([...first.sourceValues, ...(retry?.sourceValues ?? [])], quotes),
    dropped: Math.max(0, firstPass.failed.length - recovered),
  };
}

/** One page entry of a judge output (the contract's schema mirrors this). */
export interface JudgeEntry {
  sourceId: string;
  quotes: readonly CandidateQuote[];
  sourceValue: string | null;
  rationale: string;
}

export interface JudgedPage extends JudgedSource {
  /** The judge's one-line explanation, kept only when a quote verified (it is model text about the page). */
  rationale: string | null;
}

export interface JudgedPages {
  /** One result per page id passed in. */
  byPage: Map<string, JudgedPage>;
  /** First-pass quotes under a page id that wasn't sent: they can't be verified anywhere, so they are dropped. */
  unmatched: number;
}

/** Entries per known page id; a repeated id's quotes and values are merged into one. */
function byPageId(entries: readonly JudgeEntry[], pageIds: ReadonlySet<string>): { merged: Map<string, JudgeEntry[]>; unmatched: number } {
  const merged = new Map<string, JudgeEntry[]>();
  let unmatched = 0;
  for (const e of entries) {
    if (!pageIds.has(e.sourceId)) {
      unmatched += e.quotes.length;
      continue;
    }
    merged.set(e.sourceId, [...(merged.get(e.sourceId) ?? []), e]);
  }
  return { merged, unmatched };
}

const passOf = (entries: readonly JudgeEntry[] | undefined): JudgePass => ({
  quotes: (entries ?? []).flatMap((e) => e.quotes),
  sourceValues: (entries ?? []).map((e) => e.sourceValue),
});

/** First-pass quotes that didn't verify, per page id: what the one retry lists. */
export function failedQuotes(pages: ReadonlyMap<string, string>, first: readonly JudgeEntry[]): (FailedQuote & { sourceId: string })[] {
  const { merged } = byPageId(first, new Set(pages.keys()));
  return [...merged].flatMap(([sourceId, entries]) => verifyQuotes(pages.get(sourceId) ?? "", passOf(entries).quotes).failed.map((q) => ({ ...q, sourceId })));
}

/**
 * Every page's result from the judge's first pass and its retry (null when none was made or it failed):
 * pages keyed by the ids they were sent with; a page the judge left out is Nothing relevant.
 */
export function judgePages(pages: ReadonlyMap<string, string>, first: readonly JudgeEntry[], retry: readonly JudgeEntry[] | null): JudgedPages {
  const ids = new Set(pages.keys());
  const firstById = byPageId(first, ids);
  const retryById = retry ? byPageId(retry, ids).merged : null;
  const results = new Map<string, JudgedPage>();
  for (const [id, text] of pages) {
    const firstEntries = firstById.merged.get(id);
    const retryEntries = retryById?.get(id);
    const judged = judgeSource(text, passOf(firstEntries), retryById ? passOf(retryEntries) : null);
    const rationale = [...(firstEntries ?? []), ...(retryEntries ?? [])].map((e) => e.rationale.trim()).find((r) => r !== "") ?? null;
    results.set(id, { ...judged, rationale: judged.quotes.length > 0 ? rationale : null });
  }
  return { byPage: results, unmatched: firstById.unmatched };
}
