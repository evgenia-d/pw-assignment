import { describe, expect, it } from "vitest";
import { classifySource, dedupeCitations, isOnDomain, normalizeDomain, normalizeUrl, normalizeWebsite } from "./url";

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

describe("normalizeWebsite", () => {
  it("adds https to a website without a scheme and keeps only the origin", () => {
    expect(normalizeWebsite("linear.app/pricing")).toEqual({ websiteUrl: "https://linear.app", domain: "linear.app" });
  });

  it("drops a trailing dot from the host", () => {
    expect(normalizeWebsite("linear.app.")).toEqual({ websiteUrl: "https://linear.app", domain: "linear.app" });
  });

  it("upgrades http to https", () => {
    expect(normalizeWebsite("http://linear.app")).toEqual({ websiteUrl: "https://linear.app", domain: "linear.app" });
  });

  it("drops www. from the domain but keeps it in the website URL", () => {
    expect(normalizeWebsite("https://WWW.Monday.com/")).toEqual({ websiteUrl: "https://www.monday.com", domain: "monday.com" });
  });

  it("rejects input that isn't a public-looking host", () => {
    expect(normalizeWebsite("")).toBeNull();
    expect(normalizeWebsite("not a url")).toBeNull();
    expect(normalizeWebsite("localhost")).toBeNull();
    expect(normalizeWebsite("ftp://linear.app")).toBeNull();
    expect(normalizeWebsite("https://user:pw@linear.app")).toBeNull();
  });

  it("rejects IP addresses, including the decimal form of one", () => {
    expect(normalizeWebsite("127.0.0.1")).toBeNull();
    expect(normalizeWebsite("http://169.254.169.254")).toBeNull();
    expect(normalizeWebsite("https://2130706433")).toBeNull();
    expect(normalizeWebsite("https://[::1]")).toBeNull();
  });
});

describe("normalizeDomain", () => {
  it("accepts a bare domain or a URL and returns the host without www.", () => {
    expect(normalizeDomain("monday.com")).toBe("monday.com");
    expect(normalizeDomain("https://www.Notion.so/product")).toBe("notion.so");
  });

  it("rejects input without a dotted host", () => {
    expect(normalizeDomain("jira")).toBeNull();
  });
});

describe("isOnDomain", () => {
  it("accepts the domain itself, www. and subdomains", () => {
    expect(isOnDomain("https://linear.app/pricing", "linear.app")).toBe(true);
    expect(isOnDomain("https://www.linear.app/", "linear.app")).toBe(true);
    expect(isOnDomain("https://docs.linear.app/x", "linear.app")).toBe(true);
  });

  it("rejects another host that ends with the same letters", () => {
    expect(isOnDomain("https://notlinear.app/", "linear.app")).toBe(false);
    expect(isOnDomain("https://linear.app.evil.com/", "linear.app")).toBe(false);
  });
});
