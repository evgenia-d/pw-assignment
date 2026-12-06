import http, { type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fakeTransport } from "@/server/testing/fetch-fakes";
import { guardedFetch } from "./ssrf-guard";
import { type Transport, createNodeTransport, nodeTransport } from "./transport";

// A local server on loopback (no outside network). The address filter refuses loopback, so these tests
// build the same transport with plain Node agents to check decoding, encodings and timeouts.
let server: Server;
let port: number;

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === "/stall") {
      // Headers and part of a gzip body, then nothing: only the caller's timeout can end the read.
      res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" });
      res.write(gzipSync("<p>".repeat(1_000)).subarray(0, 20));
      return;
    }
    if (req.url === "/zstd") {
      res.writeHead(200, { "content-type": "text/html", "content-encoding": "zstd" });
      res.end("not really zstd");
      return;
    }
    if (req.url === "/gzip") {
      res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" });
      res.end(gzipSync("<p>compressed</p>"));
      return;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-length": "12" });
    res.end("<p>plain</p>");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => {
      resolve();
    }));
});

async function text(body: AsyncIterable<Uint8Array>): Promise<string> {
  let out = "";
  const decoder = new TextDecoder();
  for await (const chunk of body) out += decoder.decode(chunk, { stream: true });
  return out + decoder.decode();
}

describe("createNodeTransport (plain agents)", () => {
  const nodeTransport = createNodeTransport(() => new http.Agent());
  it("reads a plain body with its declared length", async () => {
    const url = new URL(`http://127.0.0.1:${String(port)}/`);
    const res = await nodeTransport({ url, headers: {}, signal: AbortSignal.timeout(5_000) });
    expect(res.status).toBe(200);
    expect(res.contentLength).toBe(12);
    expect(await text(res.body)).toBe("<p>plain</p>");
  });

  it("ends a body read when the timeout fires while the server stalls mid-body", async () => {
    const url = new URL(`http://127.0.0.1:${String(port)}/stall`);
    const signal = AbortSignal.timeout(200);
    const res = await nodeTransport({ url, headers: {}, signal });
    await expect(text(res.body)).rejects.toThrow();
    expect(signal.aborted).toBe(true);
  });

  it("flags a Content-Encoding it can't decode", async () => {
    const url = new URL(`http://127.0.0.1:${String(port)}/zstd`);
    const res = await nodeTransport({ url, headers: {}, signal: AbortSignal.timeout(5_000) });
    expect(res.encodingKnown).toBe(false);
    res.discard();
  });

  it("decompresses a gzip body and reports no declared length for it", async () => {
    const url = new URL(`http://127.0.0.1:${String(port)}/gzip`);
    const res = await nodeTransport({ url, headers: {}, signal: AbortSignal.timeout(5_000) });
    expect(res.contentLength).toBeNull();
    expect(await text(res.body)).toBe("<p>compressed</p>");
  });
});

// The whole guard over the real transport: the address filter refuses these before any connection is
// made, so no network is needed. (The public cases can't run offline; they were checked by hand.)
describe("guardedFetch over nodeTransport (request-filtering-agent)", () => {
  const live = { transport: nodeTransport, userAgent: "TestAgent/1.0" };
  const opts = { signal: AbortSignal.timeout(5_000), maxBytes: 1024, accept: () => true };

  it.each([
    ["http://127.0.0.1/", "loopback"],
    ["http://2130706433/", "decimal loopback"],
    ["http://0x7f000001/", "hex loopback"],
    ["http://0177.0.0.1/", "octal loopback"],
    ["http://0x7f.1/", "short hex loopback"],
    ["http://0.0.0.0/", "unspecified"],
    ["http://10.1.2.3/", "private"],
    ["http://172.16.0.1/", "private"],
    ["http://192.168.1.1/", "private"],
    ["http://100.64.0.1/", "CGNAT"],
    ["http://100.100.100.200/", "CGNAT (Alibaba metadata)"],
    ["http://169.254.169.254/latest/meta-data/", "link-local (cloud metadata)"],
    ["http://192.0.2.1/", "documentation"],
    ["http://198.18.0.1/", "benchmarking"],
    ["http://224.0.0.1/", "multicast"],
    ["http://240.0.0.1/", "reserved"],
    ["http://255.255.255.255/", "broadcast"],
    ["http://[::]/", "IPv6 unspecified"],
    ["http://[::1]/", "IPv6 loopback"],
    ["http://[fe80::1]/", "IPv6 link-local"],
    ["http://[fc00::1]/", "IPv6 unique local"],
    ["http://[fd00:ec2::254]/", "IPv6 metadata"],
    ["http://[ff02::1]/", "IPv6 multicast"],
    ["http://[2001:db8::1]/", "IPv6 documentation"],
    ["http://[2001:0:4136:e378::1]/", "Teredo"],
    ["http://[2002:7f00:1::1]/", "6to4"],
    ["http://[64:ff9b::7f00:1]/", "NAT64"],
    ["http://[::ffff:127.0.0.1]/", "IPv4-mapped loopback"],
    ["http://[::ffff:169.254.169.254]/", "IPv4-mapped metadata"],
    ["http://[::127.0.0.1]/", "IPv4-compatible"],
    ["http://localhost/", "a host name resolving to loopback"],
  ])("blocks %s (%s)", async (url) => {
    expect(await guardedFetch(url, live, opts)).toMatchObject({ ok: false, reason: "private_address" });
  });

  it("blocks a public host's redirect to a private address (every hop goes through the filter)", async () => {
    // Hop 1 from a fake public site; hop 2 through the real filtered transport.
    const publicSite = fakeTransport({ "https://public.example/": { status: 302, location: "http://169.254.169.254/latest/meta-data/" } });
    const transport: Transport = (request) => (request.url.hostname === "public.example" ? publicSite(request) : nodeTransport(request));
    expect(await guardedFetch("https://public.example/", { transport, userAgent: "TestAgent/1.0" }, opts)).toMatchObject({
      ok: false,
      reason: "private_address",
      finalUrl: "http://169.254.169.254/latest/meta-data/",
    });
  });
});
