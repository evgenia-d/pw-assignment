import { describe, expect, it } from "vitest";
import { type GuardOptions, guardedFetch } from "./ssrf-guard";
import { fakeTransport } from "@/server/testing/fetch-fakes";
import type { Transport } from "./transport";

function options(overrides: Partial<GuardOptions> = {}): GuardOptions {
  return { signal: AbortSignal.timeout(5_000), maxBytes: 2 * 1024 * 1024, accept: (ct) => ct?.startsWith("text/html") === true, ...overrides };
}

function deps(transport: Transport) {
  return { transport, userAgent: "TestAgent/1.0" };
}

describe("guardedFetch: fetching", () => {
  it("fetches a public page with an honest User-Agent", async () => {
    const transport = fakeTransport({ "https://linear.app/pricing": {} });
    const result = await guardedFetch("https://linear.app/pricing", deps(transport), options());
    expect(result).toMatchObject({ ok: true, finalUrl: "https://linear.app/pricing", httpStatus: 200, body: "<html><body><p>Hello</p></body></html>" });
    expect(transport.requests[0]?.headers["user-agent"]).toBe("TestAgent/1.0");
  });

  it("reports an address the transport refused as a private address (the real filter: transport.test.ts)", async () => {
    const transport = fakeTransport({}, ["internal.example"]);
    expect(await guardedFetch("https://internal.example/", deps(transport), options())).toMatchObject({ ok: false, reason: "private_address", finalUrl: "https://internal.example/" });
  });
});

describe("guardedFetch: schemes and ports", () => {
  it.each(["file:///etc/passwd", "ftp://linear.app/x", "javascript:alert(1)", "data:text/html,<p>x</p>", "gopher://linear.app/"])(
    "refuses %s",
    async (url) => {
      const transport = fakeTransport({});
      expect(await guardedFetch(url, deps(transport), options())).toMatchObject({ ok: false, reason: "unsupported_scheme" });
      expect(transport.requests).toHaveLength(0);
    },
  );

  it.each(["http://linear.app:8080/", "https://linear.app:8443/", "http://linear.app:22/", "http://linear.app:6379/"])("refuses the odd port in %s", async (url) => {
    const transport = fakeTransport({});
    expect(await guardedFetch(url, deps(transport), options())).toMatchObject({ ok: false, reason: "unsupported_port" });
    expect(transport.requests).toHaveLength(0);
  });

  it("accepts explicit ports 80 and 443", async () => {
    const transport = fakeTransport({ "https://linear.app:80/": {}, "http://linear.app:443/": {} });
    expect(await guardedFetch("https://linear.app:80/", deps(transport), options())).toMatchObject({ ok: true });
    expect(await guardedFetch("http://linear.app:443/", deps(transport), options())).toMatchObject({ ok: true });
  });

  it("refuses a URL with credentials and an unparsable one", async () => {
    expect(await guardedFetch("https://user:pass@linear.app/", deps(fakeTransport({})), options())).toMatchObject({ ok: false, reason: "invalid_url" });
    expect(await guardedFetch("not a url", deps(fakeTransport({})), options())).toMatchObject({ ok: false, reason: "invalid_url" });
  });
});

describe("guardedFetch: redirects", () => {
  it("sends every redirect hop back through the transport, so a redirect to a private host is refused", async () => {
    const transport = fakeTransport({ "https://public.example/": { status: 302, location: "http://internal.example/admin" } }, ["internal.example"]);
    const result = await guardedFetch("https://public.example/", deps(transport), options());
    expect(result).toMatchObject({ ok: false, reason: "private_address", finalUrl: "http://internal.example/admin" });
    expect(transport.requests).toHaveLength(1);
    expect(transport.stats.blocked).toBe(1);
  });

  it("never reports a non-http(s) redirect target as the final URL (it could end up as a link)", async () => {
    const transport = fakeTransport({
      "https://a.example/": { status: 302, location: "javascript:alert(document.cookie)" },
      "https://b.example/": { status: 302, location: "file:///etc/passwd" },
    });
    expect(await guardedFetch("https://a.example/", deps(transport), options())).toMatchObject({ ok: false, reason: "unsupported_scheme", finalUrl: null });
    expect(await guardedFetch("https://b.example/", deps(transport), options())).toMatchObject({ ok: false, reason: "unsupported_scheme", finalUrl: null });
  });

  it("refuses a redirect to a non-standard port without requesting it", async () => {
    const transport = fakeTransport({ "https://a.example/": { status: 302, location: "https://a.example:8080/admin" } });
    expect(await guardedFetch("https://a.example/", deps(transport), options())).toMatchObject({ ok: false, reason: "unsupported_port" });
    expect(transport.requests).toHaveLength(1);
  });

  it("refuses a redirect to a URL with credentials without requesting it", async () => {
    const transport = fakeTransport({ "https://a.example/": { status: 302, location: "https://user:pass@b.example/" } });
    expect(await guardedFetch("https://a.example/", deps(transport), options())).toMatchObject({ ok: false, reason: "invalid_url" });
    expect(transport.requests).toHaveLength(1);
  });

  it("closes every redirect response it doesn't read", async () => {
    const transport = fakeTransport({ "https://linear.app/old": { status: 301, location: "/new" }, "https://linear.app/new": {} });
    await guardedFetch("https://linear.app/old", deps(transport), options());
    expect(transport.stats.discarded).toBe(1);
  });

  it("follows a relative redirect and reports the final URL", async () => {
    const transport = fakeTransport({ "https://linear.app/old": { status: 308, location: "/pricing" }, "https://linear.app/pricing": {} });
    expect(await guardedFetch("https://linear.app/old", deps(transport), options())).toMatchObject({ ok: true, finalUrl: "https://linear.app/pricing" });
  });

  it("follows 5 redirects and gives up on the 6th", async () => {
    const chain = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`https://r.example/${String(i)}`, { status: 302, location: `/${String(i + 1)}` }]));
    const five = fakeTransport({ ...chain(5), "https://r.example/5": {} });
    expect(await guardedFetch("https://r.example/0", deps(five), options())).toMatchObject({ ok: true, finalUrl: "https://r.example/5" });
    const six = fakeTransport({ ...chain(6), "https://r.example/6": {} });
    expect(await guardedFetch("https://r.example/0", deps(six), options())).toMatchObject({ ok: false, reason: "too_many_redirects" });
    expect(six.requests).toHaveLength(6);
  });

  it("treats a redirect without a Location as an HTTP error", async () => {
    const transport = fakeTransport({ "https://linear.app/": { status: 302 } });
    expect(await guardedFetch("https://linear.app/", deps(transport), options())).toMatchObject({ ok: false, reason: "http_error", httpStatus: 302 });
  });

  it("asks mayFetch before every hop and stops when it says no", async () => {
    const asked: string[] = [];
    const transport = fakeTransport({ "https://linear.app/a": { status: 302, location: "https://other.example/b" } });
    const result = await guardedFetch(
      "https://linear.app/a",
      deps(transport),
      options({
        mayFetch: (url) => {
          asked.push(url.href);
          return Promise.resolve(url.hostname === "linear.app" ? null : "robots");
        },
      }),
    );
    expect(result).toMatchObject({ ok: false, reason: "robots", finalUrl: "https://other.example/b" });
    expect(asked).toEqual(["https://linear.app/a", "https://other.example/b"]);
    expect(transport.requests).toHaveLength(1);
  });
});

describe("guardedFetch: responses", () => {
  it("refuses a non-HTML type without reading the body", async () => {
    const transport = fakeTransport({ "https://linear.app/guide.pdf": { contentType: "application/pdf" } });
    expect(await guardedFetch("https://linear.app/guide.pdf", deps(transport), options())).toMatchObject({ ok: false, reason: "unsupported_type", httpStatus: 200 });
    expect(transport.stats.chunksRead).toBe(0);
    expect(transport.stats.discarded).toBe(1);
  });

  it("refuses a body in an encoding it can't decode instead of reading compressed bytes as text", async () => {
    const transport = fakeTransport({ "https://linear.app/": { encodingKnown: false } });
    expect(await guardedFetch("https://linear.app/", deps(transport), options())).toMatchObject({ ok: false, reason: "unsupported_type" });
    expect(transport.stats.chunksRead).toBe(0);
    expect(transport.stats.discarded).toBe(1);
  });

  it("refuses a response whose declared length is over the cap without reading it", async () => {
    const transport = fakeTransport({ "https://linear.app/": { contentLength: 3_000_000 } });
    expect(await guardedFetch("https://linear.app/", deps(transport), options())).toMatchObject({ ok: false, reason: "too_large" });
    expect(transport.stats.chunksRead).toBe(0);
    expect(transport.stats.discarded).toBe(1);
  });

  it("stops reading a streamed body as soon as it passes the cap", async () => {
    async function* endless(): AsyncIterable<Uint8Array> {
      for (;;) yield await Promise.resolve(new Uint8Array(64 * 1024));
    }
    const transport = fakeTransport({ "https://big.example/": { body: endless } });
    expect(await guardedFetch("https://big.example/", deps(transport), options({ maxBytes: 1024 * 1024 }))).toMatchObject({ ok: false, reason: "too_large" });
    expect(transport.stats.chunksRead).toBe(17);
    expect(transport.stats.discarded).toBe(1);
  });

  it("reports a non-2xx status as an HTTP error with the status", async () => {
    const transport = fakeTransport({ "https://linear.app/missing": { status: 404 } });
    expect(await guardedFetch("https://linear.app/missing", deps(transport), options())).toMatchObject({ ok: false, reason: "http_error", httpStatus: 404 });
    expect(transport.stats.discarded).toBe(1);
  });

  it("decodes the body with the charset the server declared", async () => {
    const transport = fakeTransport({ "https://cafe.example/": { contentType: "text/html; charset=iso-8859-1", body: new Uint8Array([0x63, 0x61, 0x66, 0xe9]) } });
    expect(await guardedFetch("https://cafe.example/", deps(transport), options())).toMatchObject({ ok: true, body: "café" });
  });

  it("marks a request that outlives the timeout as timed out", async () => {
    const hang = (signal: AbortSignal) =>
      new Promise<never>((_, reject) => {
        signal.addEventListener("abort", () => {
          reject(signal.reason as Error);
        });
      });
    const signal = AbortSignal.timeout(20);
    const transport: Transport = (request) => hang(request.signal);
    expect(await guardedFetch("https://slow.example/", deps(transport), options({ signal }))).toMatchObject({ ok: false, reason: "timeout" });
  });

  it("stops waiting for a robots.txt check at the page's own deadline", async () => {
    const transport = fakeTransport({ "https://linear.app/": {} });
    const never = () => new Promise<null>(() => undefined);
    const result = await guardedFetch("https://linear.app/", deps(transport), options({ signal: AbortSignal.timeout(20), mayFetch: never }));
    expect(result).toMatchObject({ ok: false, reason: "timeout" });
    expect(transport.requests).toHaveLength(0);
  });

  it("marks a refused connection as unreachable", async () => {
    expect(await guardedFetch("https://down.example/", deps(fakeTransport({})), options())).toMatchObject({ ok: false, reason: "unreachable" });
  });
});
