import "server-only";
import { MAX_PAGE_BYTES, PAGE_TIMEOUT_MS } from "@/domain/evidence-vocab";
import type { UnavailableReason } from "@/domain/evidence-vocab";
import { robotsAllows } from "@/domain/robots";
import { type GuardDeps, type GuardedResult, guardedFetch } from "./ssrf-guard";
import { nodeTransport } from "./transport";

/** Product token robots.txt groups can name; the UA says what the tool is (SPEC: honest UA). */
export const PRODUCT_TOKEN = "MiniPromptwatch";
export const USER_AGENT = `${PRODUCT_TOKEN}/0.1 (local fact-check tool; reads a few pages per check; respects robots.txt)`;

/** RFC 9309 asks crawlers to parse at least 500 KiB of robots.txt. */
const MAX_ROBOTS_BYTES = 512 * 1024;

const HTML_TYPES = new Set(["text/html", "application/xhtml+xml"]);

function isHtml(contentType: string | null): boolean {
  return contentType !== null && HTML_TYPES.has(contentType.split(";")[0]?.trim().toLowerCase() ?? "");
}

/** Page fetches for one check. Results are `GuardedResult`s: failures are reasons, never throws. */
export interface PageFetcher {
  fetch(url: string): Promise<GuardedResult>;
}

/**
 * allow-all (no robots.txt), deny-all (server error, unreachable: `reason` says which, so a site that is
 * down isn't reported as "blocked by robots"), or the file's rules.
 */
type RobotsRules = { kind: "allow_all" } | { kind: "deny_all"; reason: UnavailableReason } | { kind: "rules"; txt: string };

/**
 * A fetcher whose robots.txt cache lives as long as it does: one per check, so a check reads each site's
 * robots.txt once and the next check sees today's. robots.txt itself goes through the same guard.
 */
export function createPageFetcher(deps: GuardDeps): PageFetcher {
  const robots = new Map<string, Promise<RobotsRules>>();

  const loadRobots = async (origin: string): Promise<RobotsRules> => {
    const result = await guardedFetch(`${origin}/robots.txt`, deps, {
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
      maxBytes: MAX_ROBOTS_BYTES,
      accept: () => true,
    });
    if (result.ok) return { kind: "rules", txt: result.body };
    // RFC 9309: 4xx = no robots.txt, crawl freely; 5xx or unreachable = assume complete disallow.
    if (result.reason === "http_error" && result.httpStatus !== null && result.httpStatus >= 400 && result.httpStatus < 500) return { kind: "allow_all" };
    return { kind: "deny_all", reason: result.reason === "http_error" ? "robots" : result.reason };
  };

  const mayFetch = async (url: URL): Promise<UnavailableReason | null> => {
    let rules = robots.get(url.origin);
    if (!rules) {
      rules = loadRobots(url.origin);
      robots.set(url.origin, rules);
    }
    const r = await rules;
    if (r.kind === "rules") return robotsAllows(r.txt, PRODUCT_TOKEN, `${url.pathname}${url.search}`) ? null : "robots";
    return r.kind === "allow_all" ? null : r.reason;
  };

  return {
    fetch: (url) => guardedFetch(url, deps, { signal: AbortSignal.timeout(PAGE_TIMEOUT_MS), maxBytes: MAX_PAGE_BYTES, accept: isHtml, mayFetch }),
  };
}

/** The production fetcher: Node's HTTP stack, every connection through the address filter. */
export function createLivePageFetcher(): PageFetcher {
  return createPageFetcher({ transport: nodeTransport, userAgent: USER_AGENT });
}
