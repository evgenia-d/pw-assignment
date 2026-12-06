import { describe, expect, it } from "vitest";
import { pageLink, textFragmentUrl } from "./text-fragment";

describe("textFragmentUrl", () => {
  it("links a short one-line quote as one text directive", () => {
    expect(textFragmentUrl("https://linear.app/pricing", "Basic costs $10 per user")).toBe("https://linear.app/pricing#:~:text=Basic%20costs%20%2410%20per%20user");
  });

  it("encodes dash, comma and ampersand, which are directive syntax", () => {
    const url = textFragmentUrl("https://linear.app/pricing", "Plans - monthly, yearly & more");
    expect(url).toBe("https://linear.app/pricing#:~:text=Plans%20%2D%20monthly%2C%20yearly%20%26%20more");
  });

  it("keeps the page's own query string", () => {
    expect(textFragmentUrl("https://example.com/post?id=7&lang=en", "a quote of twenty chars")).toBe("https://example.com/post?id=7&lang=en#:~:text=a%20quote%20of%20twenty%20chars");
  });

  it("replaces the page's own fragment", () => {
    expect(textFragmentUrl("https://linear.app/docs#plans", "Basic costs $10 per user")).toBe("https://linear.app/docs#:~:text=Basic%20costs%20%2410%20per%20user");
  });

  it("uses start and end words for a quote spanning lines, since one directive can't cross blocks", () => {
    const url = textFragmentUrl("https://linear.app/pricing", "Plans for every team size\n$10 per user/month\nBilled yearly");
    expect(url).toBe("https://linear.app/pricing#:~:text=Plans%20for%20every%20team%20size,Billed%20yearly");
  });

  it("starts after leading lines too short to find (\"Basic\" also sits in the page's navigation)", () => {
    const url = textFragmentUrl("https://linear.app/pricing", "Basic\n$10 per user/month\nBilled yearly");
    expect(url).toBe("https://linear.app/pricing#:~:text=%2410%20per%20user%2Fmonth,Billed%20yearly");
  });

  it("links the last line whole when only it is long enough to find", () => {
    expect(textFragmentUrl("https://linear.app/pricing", "Basic\n$10 per user per month")).toBe("https://linear.app/pricing#:~:text=%2410%20per%20user%20per%20month");
  });

  it("links a long line of few words whole, so start and end never overlap", () => {
    const quote = "Enterprise-grade administration, SAML-based single sign-on, SCIM provisioning and auditing";
    expect(textFragmentUrl("https://linear.app/security", quote)).toBe(`https://linear.app/security#:~:text=${encodeURIComponent(quote).replaceAll("-", "%2D")}`);
  });

  it("uses the first and last words of a long one-line quote", () => {
    const quote = "Linear Business includes unlimited teams, private teams, guest accounts and Insights for every member";
    expect(textFragmentUrl("https://linear.app/", quote)).toBe("https://linear.app/#:~:text=Linear%20Business%20includes%20unlimited%20teams%2C,and%20Insights%20for%20every%20member");
  });

  it("returns null for a non-http(s) URL", () => {
    expect(textFragmentUrl("javascript:alert(1)", "Basic costs $10 per user")).toBeNull();
    expect(textFragmentUrl("file:///etc/passwd", "Basic costs $10 per user")).toBeNull();
    expect(textFragmentUrl("not a url", "Basic costs $10 per user")).toBeNull();
  });
});

describe("pageLink", () => {
  it("prefers the final URL after redirects when it is http(s)", () => {
    expect(pageLink({ url: "http://linear.app/pricing", finalUrl: "https://linear.app/pricing" })).toBe("https://linear.app/pricing");
  });

  it("falls back to the requested URL when the final URL isn't http(s)", () => {
    expect(pageLink({ url: "https://linear.app/pricing", finalUrl: "javascript:alert(1)" })).toBe("https://linear.app/pricing");
    expect(pageLink({ url: "https://linear.app/pricing", finalUrl: null })).toBe("https://linear.app/pricing");
  });

  it("is null when neither URL is http(s)", () => {
    expect(pageLink({ url: "data:text/html,hi", finalUrl: null })).toBeNull();
  });
});
