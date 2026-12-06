import { describe, expect, it } from "vitest";
import { type FakeResponse, fakeTransport } from "@/server/testing/fetch-fakes";
import { PRODUCT_TOKEN, USER_AGENT, createPageFetcher } from "./fetch-page";

const ROBOTS_OK: FakeResponse = { contentType: "text/plain", body: "User-agent: *\nDisallow: /private" };

function fetcher(routes: Record<string, FakeResponse>) {
  const transport = fakeTransport(routes, ["169.254.169.254"]);
  return { transport, pages: createPageFetcher({ transport, userAgent: USER_AGENT }) };
}

describe("createPageFetcher", () => {
  it("sends an honest User-Agent naming the tool, with its robots product token", async () => {
    const { transport, pages } = fetcher({ "https://linear.app/robots.txt": ROBOTS_OK, "https://linear.app/pricing": {} });
    await pages.fetch("https://linear.app/pricing");
    expect(USER_AGENT.startsWith(`${PRODUCT_TOKEN}/`)).toBe(true);
    expect(transport.requests.every((r) => r.headers["user-agent"] === USER_AGENT)).toBe(true);
  });

  it("returns the page's HTML when robots.txt allows it", async () => {
    const { pages } = fetcher({ "https://linear.app/robots.txt": ROBOTS_OK, "https://linear.app/pricing": { body: "<p>$10</p>" } });
    expect(await pages.fetch("https://linear.app/pricing")).toMatchObject({ ok: true, body: "<p>$10</p>", finalUrl: "https://linear.app/pricing" });
  });

  it("doesn't request a page robots.txt disallows", async () => {
    const { transport, pages } = fetcher({ "https://linear.app/robots.txt": ROBOTS_OK, "https://linear.app/private/x": {} });
    expect(await pages.fetch("https://linear.app/private/x")).toMatchObject({ ok: false, reason: "robots" });
    expect(transport.requests.map((r) => r.url.pathname)).toEqual(["/robots.txt"]);
  });

  it("reads robots.txt once per site", async () => {
    const { transport, pages } = fetcher({ "https://linear.app/robots.txt": ROBOTS_OK, "https://linear.app/a": {}, "https://linear.app/b": {} });
    await Promise.all([pages.fetch("https://linear.app/a"), pages.fetch("https://linear.app/b")]);
    expect(transport.requests.filter((r) => r.url.pathname === "/robots.txt")).toHaveLength(1);
  });

  it("treats a missing robots.txt (4xx) as allowing everything", async () => {
    const { pages } = fetcher({ "https://linear.app/robots.txt": { status: 404 }, "https://linear.app/pricing": {} });
    expect(await pages.fetch("https://linear.app/pricing")).toMatchObject({ ok: true });
  });

  it("treats a robots.txt server error as disallowing everything (RFC 9309)", async () => {
    const { pages } = fetcher({ "https://linear.app/robots.txt": { status: 503 }, "https://linear.app/pricing": {} });
    expect(await pages.fetch("https://linear.app/pricing")).toMatchObject({ ok: false, reason: "robots" });
  });

  it("treats an unreachable robots.txt as disallowing everything, reporting the site as unreachable (not as robots)", async () => {
    const { transport, pages } = fetcher({ "https://linear.app/pricing": {} });
    expect(await pages.fetch("https://linear.app/pricing")).toMatchObject({ ok: false, reason: "unreachable" });
    expect(transport.requests.map((r) => r.url.pathname)).toEqual(["/robots.txt"]);
  });

  it("checks robots.txt of the site a redirect leads to", async () => {
    const { pages } = fetcher({
      "https://linear.app/robots.txt": ROBOTS_OK,
      "https://linear.app/go": { status: 302, location: "https://other.example/blocked" },
      "https://other.example/robots.txt": { contentType: "text/plain", body: "User-agent: *\nDisallow: /blocked" },
      "https://other.example/blocked": {},
    });
    expect(await pages.fetch("https://linear.app/go")).toMatchObject({ ok: false, reason: "robots", finalUrl: "https://other.example/blocked" });
  });

  it("accepts HTML and XHTML, and refuses other types", async () => {
    const { pages } = fetcher({
      "https://a.example/robots.txt": { status: 404 },
      "https://a.example/x": { contentType: "application/xhtml+xml" },
      "https://a.example/pdf": { contentType: "application/pdf" },
      "https://a.example/json": { contentType: "application/json" },
      "https://a.example/none": { contentType: null },
    });
    expect(await pages.fetch("https://a.example/x")).toMatchObject({ ok: true });
    for (const path of ["pdf", "json", "none"]) {
      expect(await pages.fetch(`https://a.example/${path}`)).toMatchObject({ ok: false, reason: "unsupported_type" });
    }
  });

  it("reports a private address rather than robots for a blocked host", async () => {
    const { transport, pages } = fetcher({});
    expect(await pages.fetch("http://169.254.169.254/latest/meta-data/")).toMatchObject({ ok: false, reason: "private_address" });
    expect(transport.requests).toHaveLength(0);
  });
});
