import { describe, expect, it } from "vitest";
import { classifySource, dedupeCitations, normalizeUrl } from "./url";

describe("normalizeUrl", () => {
  it("lowercases the host", () => {
    expect(normalizeUrl("https://Linear.APP/Pricing")).toBe("https://linear.app/Pricing");
  });

  it("drops the fragment", () => {
    expect(normalizeUrl("https://linear.app/pricing#plans")).toBe("https://linear.app/pricing");
  });

  it("drops utm_* and ref parameters and keeps the others", () => {
    expect(normalizeUrl("https://linear.app/pricing?utm_source=openai&plan=basic&ref=x&utm_medium=y")).toBe(
      "https://linear.app/pricing?plan=basic",
    );
  });

  it("drops a trailing slash but keeps the root path", () => {
    expect(normalizeUrl("https://linear.app/pricing/")).toBe("https://linear.app/pricing");
    expect(normalizeUrl("https://linear.app/")).toBe("https://linear.app/");
  });

  it("drops the default port", () => {
    expect(normalizeUrl("https://linear.app:443/pricing")).toBe("https://linear.app/pricing");
  });

  it("gives utm, fragment and trailing-slash variants one normalized URL", () => {
    const variants = ["https://linear.app/pricing", "https://linear.app/pricing/", "https://linear.app/pricing?utm_source=openai", "https://LINEAR.app/pricing#x"];
    expect(new Set(variants.map(normalizeUrl)).size).toBe(1);
  });

  it("returns null for a non-http scheme", () => {
    expect(normalizeUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeUrl("ftp://linear.app/x")).toBeNull();
  });

  it("returns null for text that isn't a URL", () => {
    expect(normalizeUrl("linear pricing")).toBeNull();
  });
});

describe("classifySource", () => {
  const entities = { brandDomain: "linear.app", competitorDomains: ["atlassian.com", "monday.com"] };

  it("tags the brand's domain and its subdomains as own", () => {
    expect(classifySource("https://linear.app/pricing", entities)).toBe("own");
    expect(classifySource("https://www.linear.app/x", entities)).toBe("own");
    expect(classifySource("https://docs.linear.app/x", entities)).toBe("own");
  });

  it("tags a competitor's domain as competitor", () => {
    expect(classifySource("https://www.atlassian.com/software/jira", entities)).toBe("competitor");
  });

  it("doesn't treat a look-alike host as own", () => {
    expect(classifySource("https://notlinear.app/x", entities)).toBe("third_party");
    expect(classifySource("https://linear.app.evil.com/x", entities)).toBe("third_party");
  });

  it("tags anything else as third_party", () => {
    expect(classifySource("https://lifestack.ai/blog/linear-pricing", entities)).toBe("third_party");
  });
});

describe("dedupeCitations", () => {
  it("keeps the first link to each page, with its original URL", () => {
    const out = dedupeCitations([{ url: "https://linear.app/pricing?utm_source=x" }, { url: "https://linear.app/pricing/" }]);
    expect(out).toEqual([{ url: "https://linear.app/pricing?utm_source=x", normalizedUrl: "https://linear.app/pricing" }]);
  });

  it("drops a URL that isn't http(s)", () => {
    expect(dedupeCitations([{ url: "javascript:alert(1)" }])).toEqual([]);
  });
});
