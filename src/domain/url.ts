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
