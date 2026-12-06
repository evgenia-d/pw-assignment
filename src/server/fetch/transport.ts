import "server-only";
import http from "node:http";
import https from "node:https";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { RequestFilteringHttpAgent, RequestFilteringHttpsAgent } from "request-filtering-agent";

export interface TransportRequest {
  url: URL;
  headers: Record<string, string>;
  signal: AbortSignal;
}

export interface TransportResponse {
  status: number;
  location: string | null;
  contentType: string | null;
  /** Declared length of an unencoded body, if any (the cap is enforced on decoded bytes anyway). */
  contentLength: number | null;
  /** False when the Content-Encoding isn't one we decode (identity, gzip, deflate, br): the body is unusable. */
  encodingKnown: boolean;
  /** Decoded (decompressed) body, read lazily so the caller can stop at its size cap. */
  body: AsyncIterable<Uint8Array>;
  /** Closes the connection without reading the body. */
  discard: () => void;
}

/** One GET, no redirects followed. Rejects with `BlockedAddressError` when the host's address isn't public. */
export type Transport = (request: TransportRequest) => Promise<TransportResponse>;

/** The connection was refused because the host is, or resolved to, a private/loopback/metadata… address. */
export class BlockedAddressError extends Error {
  constructor() {
    super("blocked: private address");
    this.name = "BlockedAddressError";
  }
}

/**
 * request-filtering-agent checks every address of the very DNS lookup the socket connects with (and IP
 * literals before connecting), so DNS can't swap in another address after the check: only public unicast
 * passes, IPv6 only inside 2000::/3. Its errors carry no code, only this wording. If a later version
 * rewords it, the request is still blocked and only the label degrades to "couldn't connect" (a test pins
 * the label).
 */
const BLOCKED_MESSAGE = /is not allowed/;

/** A fresh filtering agent per request: no pooled sockets, every connection is checked. */
export function filteringAgent(url: URL): http.Agent {
  return url.protocol === "https:" ? new RequestFilteringHttpsAgent() : new RequestFilteringHttpAgent();
}

function header(value: string | string[] | undefined): string | null {
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

/** GET over node:http/https through `agentFor(url)`; gzip/deflate/br bodies decompressed. */
export function createNodeTransport(agentFor: (url: URL) => http.Agent): Transport {
  return (request) =>
    new Promise((resolve, reject) => {
      const client = request.url.protocol === "https:" ? https : http;
      const options = { method: "GET", headers: request.headers, signal: request.signal, agent: agentFor(request.url) };
      const req = client.request(request.url, options, (res) => {
        const encoding = header(res.headers["content-encoding"])?.trim().toLowerCase() ?? "identity";
        const decoder =
          encoding === "gzip" || encoding === "x-gzip"
            ? createGunzip()
            : encoding === "deflate"
              ? createInflate()
              : encoding === "br"
                ? createBrotliDecompress()
                : null;
        const body = decoder ? res.pipe(decoder) : res;
        if (decoder) {
          res.on("error", (error) => decoder.destroy(error));
        }
        const length = Number(header(res.headers["content-length"]));
        resolve({
          status: res.statusCode ?? 0,
          location: header(res.headers.location),
          contentType: header(res.headers["content-type"]),
          contentLength: decoder === null && Number.isFinite(length) && length >= 0 ? length : null,
          encodingKnown: decoder !== null || encoding === "identity" || encoding === "",
          body,
          discard: () => {
            res.destroy();
            decoder?.destroy();
          },
        });
      });
      req.on("error", (error) => {
        reject(BLOCKED_MESSAGE.test(error.message) ? new BlockedAddressError() : error);
      });
      req.end();
    });
}

/** The production transport: every connection goes through the address filter. */
export const nodeTransport: Transport = createNodeTransport(filteringAgent);
