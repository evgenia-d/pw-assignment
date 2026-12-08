/**
 * Evidence vocabularies, shared by the schema (CHECK constraints) and the evidence and judge stages, and
 * the rule that picks which pages are checked for which claim group (SPEC "Evidence pages").
 */
import { MAX_PAGE_CHARS, MIN_PAGE_CHARS, cutText, htmlToText } from "./html-to-text";
import { type SourceType, normalizeUrl } from "./url";

export const SNAPSHOT_STATUSES = ["ok", "unavailable"] as const;
export type SnapshotStatus = (typeof SNAPSHOT_STATUSES)[number];

/** Which pages may decide an outcome: the brand's own, or a third party's. */
export const EVIDENCE_TIERS = ["own", "third_party"] as const;
export type EvidenceTier = (typeof EVIDENCE_TIERS)[number];

/**
 * How much of a cited third-party page the judge reads (SPEC, settled 2026-12-06). Third-party pages are
 * sent uncached in every judge call and were most of its cost; the facts a blog states about the brand
 * are rarely past its first 15k characters. Own pages are read whole (they are the authority, and cached).
 */
export const MAX_CITED_JUDGE_CHARS = 15_000;

/** The most of a page's stored text the judge reads: the cap for a cited page, null (all of it) for an own page. */
function judgeCharLimit(tier: EvidenceTier): number | null {
  return tier === "third_party" ? MAX_CITED_JUDGE_CHARS : null;
}

/** The part of a page's stored text the judge reads, and its quotes are checked against: a prefix, so offsets hold for the stored text. */
export function judgedText(text: string, tier: EvidenceTier): string {
  const limit = judgeCharLimit(tier);
  return limit === null ? text : cutText(text, limit);
}

/** How many characters of a readable page were checked, as the note shows it; null when the whole page was. */
export function checkedChars(tier: EvidenceTier, storedLength: number, storedTruncated: boolean): number | null {
  const limit = judgeCharLimit(tier);
  if (limit !== null && storedLength > limit) return limit;
  return storedTruncated ? MAX_PAGE_CHARS : null;
}

/** Why a page couldn't be used as evidence. Stored on the snapshot; the UI shows the label. */
export const UNAVAILABLE_REASONS = [
  "invalid_url",
  "unsupported_scheme",
  "unsupported_port",
  "private_address",
  "robots",
  "too_many_redirects",
  "http_error",
  "unsupported_type",
  "too_large",
  "timeout",
  "unreachable",
  "near_empty",
  "unreadable",
] as const;
export type UnavailableReason = (typeof UNAVAILABLE_REASONS)[number];

/** SPEC fetch etiquette: 2 MB cap per page (streamed), 15 s per page. */
export const MAX_PAGE_BYTES = 2 * 1024 * 1024;
export const PAGE_TIMEOUT_MS = 15_000;

/** Wording from SPEC Edge cases ("blocked: private address", "blocked by robots", "unsupported type"). */
export const UNAVAILABLE_REASON_LABELS: Record<UnavailableReason, string> = {
  invalid_url: "invalid URL",
  unsupported_scheme: "blocked: not http(s)",
  unsupported_port: "blocked: non-standard port",
  private_address: "blocked: private address",
  robots: "blocked by robots",
  too_many_redirects: "too many redirects",
  http_error: "page returned an error",
  unsupported_type: "unsupported type",
  too_large: `page over ${String(MAX_PAGE_BYTES / 1024 / 1024)} MB`,
  timeout: "timed out",
  unreachable: "couldn't connect",
  near_empty: "near-empty page (likely rendered by JavaScript)",
  unreadable: "couldn't read page",
};

/** What a guarded fetch returns (server/fetch/ssrf-guard.ts uses this type as its result). */
export type PageResult =
  | { ok: true; finalUrl: string; httpStatus: number; contentType: string | null; body: string }
  | { ok: false; reason: UnavailableReason; httpStatus: number | null; finalUrl: string | null };

/** A snapshot row's content: the page's normalized text, or why there is none. */
export interface PageSnapshot {
  status: SnapshotStatus;
  unavailableReason: UnavailableReason | null;
  httpStatus: number | null;
  finalUrl: string | null;
  contentType: string | null;
  text: string | null;
  truncated: boolean;
  fetchedAt: string;
}

function unavailableSnapshot(reason: UnavailableReason, page: { httpStatus: number | null; finalUrl: string | null; contentType?: string | null }, fetchedAt: string): PageSnapshot {
  return { status: "unavailable", unavailableReason: reason, httpStatus: page.httpStatus, finalUrl: page.finalUrl, contentType: page.contentType ?? null, text: null, truncated: false, fetchedAt };
}

/**
 * A fetch result → what is stored (SPEC: failed, blocked or near-empty pages are unavailable with a
 * reason). Never throws: a page the HTML cleaner can't handle is "unreadable", so one hostile page can't
 * fail the run.
 */
export function snapshotFromPage(page: PageResult, fetchedAt: string): PageSnapshot {
  if (!page.ok) return unavailableSnapshot(page.reason, page, fetchedAt);
  let converted: ReturnType<typeof htmlToText>;
  try {
    converted = htmlToText(page.body);
  } catch {
    converted = null;
  }
  if (!converted) return unavailableSnapshot("unreadable", page, fetchedAt);
  if (converted.text.length < MIN_PAGE_CHARS) return unavailableSnapshot("near_empty", page, fetchedAt);
  return { status: "ok", unavailableReason: null, httpStatus: page.httpStatus, finalUrl: page.finalUrl, contentType: page.contentType, text: converted.text, truncated: converted.truncated, fetchedAt };
}

/** SPEC: ≤3 third-party cited pages per claim group. */
export const MAX_THIRD_PARTY_PER_GROUP = 3;

/** One citation of one of a group's answers. */
export interface CitedPage {
  answerId: string;
  url: string;
  normalizedUrl: string;
  sourceType: SourceType;
}

export interface EvidencePlanInput {
  /** The project's pages to check, in their configured order. */
  ownUrls: readonly string[];
  /** Each group with the citations of its answers, in answer order then citation order. */
  groups: readonly { groupId: string; citations: readonly CitedPage[] }[];
}

/** A page to fetch once for the whole check. `url` is the first link seen; `normalizedUrl` is the key. */
export interface PlannedPage {
  url: string;
  normalizedUrl: string;
  sourceType: SourceType;
}

/** A page checked for one group. `citedByCount` = distinct answers of the group that cite it. */
export interface PlannedSource {
  normalizedUrl: string;
  tier: EvidenceTier;
  citedByCount: number;
}

export interface EvidencePlan {
  pages: PlannedPage[];
  groups: { groupId: string; sources: PlannedSource[] }[];
}

/** Distinct citing answers per normalized URL, in first-cited order (Map keeps insertion order). */
function citingAnswers(citations: readonly Pick<CitedPage, "answerId" | "normalizedUrl">[]): Map<string, Set<string>> {
  const byUrl = new Map<string, Set<string>>();
  for (const c of citations) {
    const answers = byUrl.get(c.normalizedUrl) ?? new Set<string>();
    answers.add(c.answerId);
    byUrl.set(c.normalizedUrl, answers);
  }
  return byUrl;
}

/** Origin + path, no query: "/pricing?sid=abc" and "/pricing" are one page. */
function pathKey(normalizedUrl: string): string {
  try {
    const u = new URL(normalizedUrl);
    return `${u.origin}${u.pathname.replace(/\/$/, "")}`;
  } catch {
    return normalizedUrl;
  }
}

/** The configured own page a citation points at: the same URL, else the only one at the same origin and path. */
function ownPageFor(normalizedUrl: string, ownKeys: readonly string[]): string | undefined {
  if (ownKeys.includes(normalizedUrl)) return normalizedUrl;
  const samePath = ownKeys.filter((k) => pathKey(k) === pathKey(normalizedUrl));
  return samePath.length === 1 ? samePath[0] : undefined;
}

/** Distinct citing answers per configured own page (same URL, or the one own page at that origin and path). */
function ownCitedBy(citations: readonly { answerId: string; normalizedUrl: string }[], ownKeys: readonly string[]): Map<string, number> {
  const byPage = new Map<string, Set<string>>();
  for (const c of citations) {
    const page = ownPageFor(c.normalizedUrl, ownKeys);
    if (page) byPage.set(page, (byPage.get(page) ?? new Set()).add(c.answerId));
  }
  return new Map([...byPage].map(([page, answers]) => [page, answers.size]));
}

/**
 * "Cited by N answers" for each of a group's checked pages, from the citations of the answers it still has:
 * an own page counts citations of its URL or its path (as when the run planned it), a third-party page
 * its exact URL. Used again after a prompt delete removes some of the group's answers.
 */
export function citedByCounts(citations: readonly { answerId: string; normalizedUrl: string }[], sources: readonly { normalizedUrl: string; tier: EvidenceTier }[]): number[] {
  const ownKeys = sources.filter((s) => s.tier === "own").map((s) => s.normalizedUrl);
  const own = ownCitedBy(citations, ownKeys);
  const exact = citingAnswers(citations);
  return sources.map((s) => (s.tier === "own" ? (own.get(s.normalizedUrl) ?? 0) : (exact.get(s.normalizedUrl)?.size ?? 0)));
}

/**
 * Which pages to fetch and which to check per group:
 * - own list = the configured pages only, the same for every group (so the judge's own-page bundle can be
 *   prompt-cached). An own-site citation counts toward the configured page it points at (same URL, or the
 *   one configured page at its origin and path, so "/pricing?sid=…" counts for "/pricing"); an unlisted
 *   own-site page (blog, changelog) isn't fetched, so an old post can't become authoritative;
 * - per group, up to 3 third-party pages (competitor sites included) cited by its answers, most-cited
 *   first, ties in first-cited order;
 * - every page once, keyed by normalized URL. No groups → nothing to fetch.
 */
export function planEvidence(input: EvidencePlanInput): EvidencePlan {
  if (input.groups.length === 0) return { pages: [], groups: [] };

  const pages = new Map<string, PlannedPage>();
  const add = (page: PlannedPage) => {
    if (!pages.has(page.normalizedUrl)) pages.set(page.normalizedUrl, page);
  };

  for (const url of input.ownUrls) {
    const normalizedUrl = normalizeUrl(url);
    if (normalizedUrl) add({ url, normalizedUrl, sourceType: "own" });
  }
  const ownKeys = [...pages.keys()];

  const groups = input.groups.map((g) => {
    const citing = citingAnswers(g.citations);
    const ownCiting = ownCitedBy(g.citations, ownKeys);
    const own: PlannedSource[] = ownKeys.map((normalizedUrl) => ({ normalizedUrl, tier: "own", citedByCount: ownCiting.get(normalizedUrl) ?? 0 }));

    const firstCite = new Map<string, CitedPage>();
    // A page already on the own list is checked as own, never a second time as third-party.
    for (const c of g.citations) {
      if (c.sourceType !== "own" && !ownKeys.includes(c.normalizedUrl) && !firstCite.has(c.normalizedUrl)) firstCite.set(c.normalizedUrl, c);
    }
    // Array.prototype.sort is stable, so equal counts keep first-cited order.
    const thirdParty = [...firstCite.values()]
      .map((c) => ({ cite: c, count: citing.get(c.normalizedUrl)?.size ?? 0 }))
      .sort((a, b) => b.count - a.count)
      .slice(0, MAX_THIRD_PARTY_PER_GROUP);
    for (const { cite } of thirdParty) add({ url: cite.url, normalizedUrl: cite.normalizedUrl, sourceType: cite.sourceType });

    const sources: PlannedSource[] = [
      ...own,
      ...thirdParty.map(({ cite, count }) => ({ normalizedUrl: cite.normalizedUrl, tier: "third_party" as const, citedByCount: count })),
    ];
    return { groupId: g.groupId, sources };
  });

  return { pages: [...pages.values()], groups };
}
