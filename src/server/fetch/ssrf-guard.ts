import "server-only";
import type { PageResult } from "@/domain/evidence";
import type { UnavailableReason } from "@/domain/evidence-vocab";
import { BlockedAddressError, type Transport } from "./transport";

/**
 * The only way the server fetches a URL that came from a model, a page or a user (CLAUDE.md hard rule).
 *
 * Per hop: http/https only, port 80/443 only, no credentials (checked here); the address checked where
 * the connection is made, by request-filtering-agent in the transport (only public addresses, the same
 * DNS answer it connects to, IP literals in any notation WHATWG URL accepts); redirects followed by hand
 * (≤5), each hop checked again. The body is read as a stream and abandoned past `maxBytes`. Never throws:
 * every failure is a reason.
 */

export const MAX_REDIRECTS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const ALLOWED_PORTS = new Set(["", "80", "443"]);

export interface GuardDeps {
  transport: Transport;
  /** Sent on every request (SPEC: honest UA). */
  userAgent: string;
}

export interface GuardOptions {
  /** Covers the whole fetch: every hop, its DNS lookup, robots check and body. */
  signal: AbortSignal;
  maxBytes: number;
  /** Content types worth reading (checked before the body is read). */
  accept: (contentType: string | null) => boolean;
  /**
   * Asked before each hop's request, after its address checks (robots.txt): null = go ahead, else the
   * reason the page is unavailable. Waited on only until the page's own deadline.
   */
  mayFetch?: (url: URL) => Promise<UnavailableReason | null>;
}

/** Defined in the domain, where `snapshotFromPage` turns it into what is stored. */
export type GuardedResult = PageResult;

function fail(reason: UnavailableReason, finalUrl: string | null, httpStatus: number | null = null): GuardedResult {
  return { ok: false, reason, httpStatus, finalUrl };
}

/** Scheme, credentials and port: the checks that need no network. */
function urlProblem(url: URL): UnavailableReason | null {
  if (url.protocol !== "http:" && url.protocol !== "https:") return "unsupported_scheme";
  if (url.username !== "" || url.password !== "") return "invalid_url";
  if (!ALLOWED_PORTS.has(url.port)) return "unsupported_port";
  return null;
}

/** `promise`, or a rejection as soon as `signal` aborts (a robots.txt load is shared, so it can't take the page's signal). */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason as Error);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(signal.reason as Error);
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(resolve, reject).finally(() => {
      signal.removeEventListener("abort", onAbort);
    });
  });
}

function charsetOf(contentType: string | null): string {
  return /charset\s*=\s*"?([^";\s]+)/i.exec(contentType ?? "")?.[1] ?? "utf-8";
}

function decode(bytes: Uint8Array, contentType: string | null): string {
  try {
    return new TextDecoder(charsetOf(contentType)).decode(bytes);
  } catch {
    // Unknown charset label: UTF-8 is the web's default.
    return new TextDecoder().decode(bytes);
  }
}

/** Reads at most `maxBytes`; null when the body is longer (the stream is abandoned, not drained). */
async function readCapped(body: AsyncIterable<Uint8Array>, maxBytes: number): Promise<Uint8Array | null> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of body) {
    total += chunk.byteLength;
    if (total > maxBytes) return null;
    chunks.push(chunk);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

async function fetchHops(input: string, deps: GuardDeps, opts: GuardOptions, at: { url: string | null }): Promise<GuardedResult> {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return fail("invalid_url", null);
  }

  for (let redirects = 0; ; redirects++) {
    const problem = urlProblem(url);
    // A javascript:/data:/file: target is never reported back: it could end up rendered as a link.
    if (problem) return fail(problem, problem === "unsupported_port" ? url.href : null);
    at.url = url.href;
    if (opts.mayFetch) {
      const refused = await untilAborted(opts.mayFetch(url), opts.signal);
      if (refused) return fail(refused, url.href);
    }

    const res = await deps.transport({
      url,
      headers: {
        "user-agent": deps.userAgent,
        accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
        "accept-encoding": "gzip, deflate, br",
      },
      signal: opts.signal,
    });

    if (REDIRECT_STATUSES.has(res.status)) {
      res.discard();
      if (res.location === null) return fail("http_error", url.href, res.status);
      if (redirects >= MAX_REDIRECTS) return fail("too_many_redirects", url.href, res.status);
      try {
        url = new URL(res.location, url);
      } catch {
        return fail("invalid_url", url.href, res.status);
      }
      continue;
    }
    if (res.status < 200 || res.status > 299) {
      res.discard();
      return fail("http_error", url.href, res.status);
    }
    if (!res.encodingKnown || !opts.accept(res.contentType)) {
      res.discard();
      return fail("unsupported_type", url.href, res.status);
    }
    if (res.contentLength !== null && res.contentLength > opts.maxBytes) {
      res.discard();
      return fail("too_large", url.href, res.status);
    }
    const bytes = await readCapped(res.body, opts.maxBytes);
    if (bytes === null) {
      res.discard();
      return fail("too_large", url.href, res.status);
    }
    return { ok: true, finalUrl: url.href, httpStatus: res.status, contentType: res.contentType, body: decode(bytes, res.contentType) };
  }
}

export async function guardedFetch(input: string, deps: GuardDeps, opts: GuardOptions): Promise<GuardedResult> {
  const at = { url: null as string | null };
  try {
    return await fetchHops(input, deps, opts, at);
  } catch (error) {
    // A blocked address, or a DNS failure, refused connection, TLS error, reset, or the signal's timeout.
    if (error instanceof BlockedAddressError) return fail("private_address", at.url);
    return fail(opts.signal.aborted ? "timeout" : "unreachable", at.url);
  }
}
