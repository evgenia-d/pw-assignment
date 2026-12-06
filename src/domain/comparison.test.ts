import { describe, expect, it } from "vitest";
import { aiStatement, differingWords, pageStatement, splitLead } from "./comparison";

describe("aiStatement", () => {
  it("is the claimed value for a value claim", () => {
    expect(aiStatement({ value: "$8", polarity: "affirms", canonicalText: "Linear Basic costs $8 per user per month." })).toBe("$8");
  });

  it("is the claim text for a yes/no claim, since 'yes' alone says nothing", () => {
    expect(aiStatement({ value: "yes", polarity: "affirms", canonicalText: "Linear has a free plan." })).toBe("Linear has a free plan.");
    expect(aiStatement({ value: " No ", polarity: "affirms", canonicalText: "Linear has no free plan." })).toBe("Linear has no free plan.");
  });

  it("is the claim text for a denial, since the bare value would read as the opposite", () => {
    expect(aiStatement({ value: "SAML SSO", polarity: "denies", canonicalText: "Linear doesn't offer SAML SSO." })).toBe("Linear doesn't offer SAML SSO.");
  });
});

describe("differingWords", () => {
  it("marks the words of one side that the other side doesn't have", () => {
    expect(differingWords("Unlimited issues on the Free plan", "250 issues on the Free plan")).toEqual([
      { text: "Unlimited", differs: true },
      { text: " issues on the Free plan", differs: false },
    ]);
  });

  it("compares words ignoring case and trailing punctuation", () => {
    expect(differingWords("Free plan.", "free Plan").every((p) => !p.differs)).toBe(true);
  });

  it("returns nothing for empty input", () => {
    expect(differingWords("", "x")).toEqual([]);
  });
});

describe("pageStatement", () => {
  const supports = { label: "supports" as const, text: "Basic is $8 for startups" };
  const contradicts = { label: "contradicts" as const, text: "Basic $10 per user/month" };

  it("is the page's verified source value when it has one", () => {
    expect(pageStatement({ sourceValue: "$10", quotes: [supports, contradicts] }, "conflicting")).toBe("$10");
  });

  it("falls back to a contradicting quote for a conflict, never the Mixed page's supporting one", () => {
    expect(pageStatement({ sourceValue: null, quotes: [supports, contradicts] }, "conflicting")).toBe(contradicts.text);
  });

  it("falls back to a supporting quote for a confirmation", () => {
    expect(pageStatement({ sourceValue: null, quotes: [contradicts, supports] }, "confirmed")).toBe(supports.text);
  });

  it("is null when the page has nothing that decides", () => {
    expect(pageStatement({ sourceValue: null, quotes: [{ label: "related", text: "Billed yearly" }] }, "conflicting")).toBeNull();
  });
});

describe("splitLead", () => {
  it("splits a leading figure from its unit", () => {
    expect(splitLead("$10 per user / month, billed yearly")).toEqual({ lead: "$10", rest: "per user / month, billed yearly" });
  });

  it("keeps a figure with no unit whole", () => {
    expect(splitLead("$14")).toEqual({ lead: "$14", rest: "" });
  });

  it("doesn't split a value that starts with a word", () => {
    expect(splitLead("around $50 per user")).toEqual({ lead: "around $50 per user", rest: "" });
  });

  it("doesn't split a long first token", () => {
    expect(splitLead("2019-01-15T00:00 founded")).toEqual({ lead: "2019-01-15T00:00 founded", rest: "" });
  });
});
