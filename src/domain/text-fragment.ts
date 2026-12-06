/**
 * Live-page links that scroll to a quote (SPEC "Quotes and pages": every URL is a live link with a text
 * fragment `#:~:text=` to the quote). Only http(s) URLs ever become links.
 */

/** Longest one-line quote linked whole; past it the link uses its first and last words. */
const MAX_WHOLE_QUOTE = 80;
const EDGE_WORDS = 5;

function httpUrl(input: string | null): URL | null {
  if (input === null) return null;
  try {
    const url = new URL(input);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/**
 * Percent-encodes a directive term. `-`, `,` and `&` are directive syntax (prefix-, start,end, -suffix,
 * directive separator), so they're encoded too; encodeURIComponent already does `,` and `&`.
 */
function encodeTerm(text: string): string {
  return encodeURIComponent(text).replaceAll("-", "%2D");
}

const words = (line: string) => line.split(/\s+/).filter((w) => w !== "");

/** A start line with fewer words ("Basic") likely also appears earlier on the page (navigation, plan cards). */
const MIN_START_WORDS = 3;

/**
 * `#:~:text=` for a quote. Leading lines too short to find uniquely are skipped. One line left: matched
 * whole when up to 80 chars or 10 words (so start and end can't overlap); otherwise, or when the quote
 * spans lines (a single text directive can't cross block boundaries), matched as `start,end`: the first
 * words of its first line to the last words of its last line.
 */
function textDirective(quote: string): string {
  const lines = quote.split("\n").map((l) => words(l).join(" ")).filter((l) => l !== "");
  while (lines.length > 1 && words(lines[0] ?? "").length < MIN_START_WORDS) lines.shift();
  const first = lines[0] ?? "";
  const last = lines[lines.length - 1] ?? "";
  if (lines.length <= 1 && (first.length <= MAX_WHOLE_QUOTE || words(first).length <= 2 * EDGE_WORDS)) return `text=${encodeTerm(first)}`;
  const start = words(first).slice(0, EDGE_WORDS).join(" ");
  const end = words(last).slice(-EDGE_WORDS).join(" ");
  return `text=${encodeTerm(start)},${encodeTerm(end)}`;
}

/** The page URL with a text fragment to the quote; its query string is kept, its own fragment replaced. Null unless http(s). */
export function textFragmentUrl(pageUrl: string, quote: string): string | null {
  const url = httpUrl(pageUrl);
  if (!url) return null;
  url.hash = "";
  return `${url.toString()}#:~:${textDirective(quote)}`;
}

/** The URL to link for a fetched page: where it ended up after redirects, else where it was asked for; null unless http(s). */
export function pageLink(page: { url: string; finalUrl: string | null }): string | null {
  return httpUrl(page.finalUrl)?.toString() ?? httpUrl(page.url)?.toString() ?? null;
}
