import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";
import { config, proxy } from "./proxy";

const request = (method: string, headers: Record<string, string>) => new Request("http://localhost:3000/api/projects", { method, headers });

describe("proxy", () => {
  it("lets the app's own write through to the route", () => {
    expect(proxy(request("POST", { host: "localhost:3000", origin: "http://localhost:3000" }))).toBeUndefined();
  });

  it("answers 403 with the error shape when another site posts", async () => {
    const res = proxy(request("POST", { host: "localhost:3000", origin: "https://evil.example" }));
    expect(res?.status).toBe(403);
    expect(await res?.json()).toEqual({ error: { code: "foreign_origin", message: "Changes are only accepted from the app's own pages." } });
  });

  it("answers 403 to a request for another host name (DNS rebinding)", () => {
    expect(proxy(request("GET", { host: "evil.example:3000" }))?.status).toBe(403);
  });

  it("runs on pages, the API, the image optimizer and dev reloads, but not on built JS/CSS", () => {
    const matches = (path: string) => config.matcher.some((m) => new RegExp(`^${m}$`).test(path));
    for (const path of ["/", "/api/projects", "/projects/x/claims", "/_next/image", "/_next/webpack-hmr", "/favicon.ico"]) expect(matches(path)).toBe(true);
    expect(matches("/_next/static/chunks/a.js")).toBe(false);
  });
});

describe("next.config headers", () => {
  it("forbids every page from being framed by another site (clickjacking)", async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    expect(rules).toContainEqual({
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Frame-Options", value: "DENY" },
      ],
    });
  });
});
