/** Test fakes for the fetch layer: a transport serving canned responses by URL. The real address filter is tested in transport.test.ts. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { USER_AGENT, createPageFetcher } from "@/server/fetch/fetch-page";
import { BlockedAddressError, type Transport, type TransportRequest } from "@/server/fetch/transport";

export const HTML = "text/html; charset=utf-8";

export interface FakeResponse {
  status?: number;
  location?: string;
  contentType?: string | null;
  contentLength?: number;
  body?: string | Uint8Array | (() => AsyncIterable<Uint8Array>);
  /** False for a Content-Encoding the transport can't decode (default true). */
  encodingKnown?: boolean;
}

/**
 * Serves responses by exact URL; records each request, how many body chunks were pulled and how many
 * responses were discarded. A host in `blockedHosts` is refused the way the real address filter refuses
 * a private address (BlockedAddressError, nothing recorded as a request).
 */
export function fakeTransport(
  routes: Record<string, FakeResponse | (() => Promise<never>)>,
  blockedHosts: readonly string[] = [],
): Transport & { requests: TransportRequest[]; stats: { chunksRead: number; discarded: number; blocked: number } } {
  const state = { requests: [] as TransportRequest[], chunksRead: 0, discarded: 0, blocked: 0 };
  const transport: Transport = (request) => {
    if (blockedHosts.includes(request.url.hostname)) {
      state.blocked++;
      return Promise.reject(new BlockedAddressError());
    }
    state.requests.push(request);
    const route = routes[request.url.href];
    if (route === undefined) return Promise.reject(new Error(`connect ECONNREFUSED ${request.url.href}`));
    if (typeof route === "function") return route();
    const body = route.body ?? "<html><body><p>Hello</p></body></html>";
    async function* chunks(): AsyncIterable<Uint8Array> {
      const source = typeof body === "function" ? body() : [typeof body === "string" ? new TextEncoder().encode(body) : body];
      for await (const chunk of source) {
        state.chunksRead++;
        yield chunk;
      }
    }
    return Promise.resolve({
      status: route.status ?? 200,
      location: route.location ?? null,
      contentType: route.contentType === undefined ? HTML : route.contentType,
      contentLength: route.contentLength ?? null,
      encodingKnown: route.encodingKnown ?? true,
      body: chunks(),
      discard: () => {
        state.discarded++;
      },
    });
  };
  // `stats` is the live state object (Object.assign would copy a getter's value once).
  return Object.assign(transport, { requests: state.requests, stats: state });
}


const LINEAR_PAGES = "fixtures/pages/linear";

/**
 * The saved Linear pages (fixtures/pages/linear/meta.json) as routes, read lazily, plus robots.txt as a
 * 404 (allow all). `extra` adds or overrides routes, e.g. a cited third-party page.
 */
export function linearRoutes(extra: Record<string, FakeResponse> = {}): Record<string, FakeResponse> {
  const meta = JSON.parse(readFileSync(join(LINEAR_PAGES, "meta.json"), "utf8")) as { pages: { url: string; file: string }[] };
  const routes: Record<string, FakeResponse> = { "https://linear.app/robots.txt": { status: 404 } };
  for (const page of meta.pages) {
    routes[page.url] = {
      body: async function* () {
        yield await Promise.resolve(readFileSync(join(LINEAR_PAGES, page.file)));
      },
    };
  }
  return { ...routes, ...extra };
}

/**
 * A page fetcher for pipeline tests: the real guard and robots logic over a transport serving `routes`.
 * Unknown URLs are refused connections; `blockedHosts` (default: the cloud metadata IP) are refused as
 * private addresses.
 */
export function testPageFetcher(routes: Record<string, FakeResponse> = linearRoutes(), blockedHosts: readonly string[] = ["169.254.169.254"]) {
  const transport = fakeTransport(routes, blockedHosts);
  return { transport, fetcher: createPageFetcher({ transport, userAgent: USER_AGENT }) };
}
