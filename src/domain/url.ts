/**
 * URL normalization (one row per page however it was linked) and source-type tagging for citations.
 * The original URL is stored next to the normalized one; only the normalized one is compared.
 */

const TRACKING_PARAM = /^(utm_.+|ref)$/i;

/** Normalized http(s) URL, or null when the input isn't one. */
export function normalizeUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;

  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (TRACKING_PARAM.test(key)) url.searchParams.delete(key);
  }
  if (url.pathname.length > 1 && url.pathname.endsWith("/")) url.pathname = url.pathname.replace(/\/+$/, "");
  // URL already lowercases the host and drops default ports.
  return url.toString().replace(/\?$/, "");
}

export const SOURCE_TYPES = ["own", "competitor", "third_party"] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

function bareHost(host: string): string {
  return host.toLowerCase().replace(/^www\./, "");
}

function onDomain(host: string, domain: string): boolean {
  const d = bareHost(domain);
  return host === d || host.endsWith(`.${d}`);
}

const IP_LITERAL = /^(\d+\.){3}\d+$|^\[/;
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;

/** Parses user input as an http(s) URL, adding https:// when no scheme was typed. Null for anything else. */
function parseWebInput(input: string): URL | null {
  const trimmed = input.trim();
  if (trimmed === "") return null;
  let url: URL;
  try {
    url = new URL(HAS_SCHEME.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username !== "" || url.password !== "") return null;
  // "linear.app." is the same host; keeping the dot would break domain matching everywhere.
  if (url.hostname.endsWith(".")) url.hostname = url.hostname.slice(0, -1);
  // A site has a dotted host name; "localhost" or a bare word is a typo, not a website. IP literals
  // (URL turns "2130706433" into "127.0.0.1") aren't a brand's site either.
  if (!url.hostname.includes(".") || IP_LITERAL.test(url.hostname)) return null;
  return url;
}

/**
 * A project's website as typed ("linear.app", "http://linear.app/pricing") → its https origin and its
 * domain (host without "www."). SPEC Edge cases: "website URL without scheme normalized to https origin".
 */
export function normalizeWebsite(input: string): { websiteUrl: string; domain: string } | null {
  const url = parseWebInput(input);
  if (!url) return null;
  return { websiteUrl: `https://${url.hostname}`, domain: bareHost(url.hostname) };
}

/** A competitor's domain as typed (bare host or URL) → host without "www.". */
export function normalizeDomain(input: string): string | null {
  const url = parseWebInput(input);
  return url ? bareHost(url.hostname) : null;
}

/** True when the URL's host is the domain, www.domain or a subdomain of it. */
export function isOnDomain(url: string, domain: string): boolean {
  try {
    return onDomain(bareHost(new URL(url).hostname), domain);
  } catch {
    return false;
  }
}

/** own = the brand's domain or a subdomain; competitor = a competitor's; else third_party. */
export function classifySource(url: string, domains: { brandDomain: string; competitorDomains: readonly string[] }): SourceType {
  let host: string;
  try {
    host = bareHost(new URL(url).hostname);
  } catch {
    return "third_party";
  }
  if (onDomain(host, domains.brandDomain)) return "own";
  if (domains.competitorDomains.some((d) => onDomain(host, d))) return "competitor";
  return "third_party";
}

/** One entry per page however it was linked (first link wins, original URL kept); non-http(s) URLs are dropped. */
export function dedupeCitations<T extends { url: string }>(cited: readonly T[]): (T & { normalizedUrl: string })[] {
  const seen = new Set<string>();
  return cited.flatMap((c) => {
    const normalizedUrl = normalizeUrl(c.url);
    if (!normalizedUrl || seen.has(normalizedUrl)) return [];
    seen.add(normalizedUrl);
    return [{ ...c, normalizedUrl }];
  });
}
