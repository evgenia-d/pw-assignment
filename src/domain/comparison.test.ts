import { describe, expect, it } from "vitest";
import { aiStatement, comparisonParts, differingWords, pageStatement, splitLead } from "./comparison";

describe("aiStatement", () => {
  it("is the claimed value for a value claim", () => {
    expect(aiStatement({ value: "$8", polarity: "affirms", canonicalText: "Linear Basic costs $8 per user per month.", sentence: "Basic is $8 per user." })).toBe("$8");
  });

  it("is the claim text for a yes/no claim, since 'yes' alone says nothing", () => {
    expect(aiStatement({ value: "yes", polarity: "affirms", canonicalText: "Linear has a free plan.", sentence: "It has a free plan." })).toBe("Linear has a free plan.");
    expect(aiStatement({ value: " No ", polarity: "affirms", canonicalText: "Linear has no free plan.", sentence: "No free plan." })).toBe("Linear has no free plan.");
  });

  it("is the claim text for a denial, since the bare value would read as the opposite", () => {
    expect(aiStatement({ value: "SAML SSO", polarity: "denies", canonicalText: "Linear doesn't offer SAML SSO.", sentence: "No SAML SSO." })).toBe("Linear doesn't offer SAML SSO.");
  });

  it("is the claim text when the value isn't in the answer's verified sentence (the extractor may have sharpened it)", () => {
    expect(aiStatement({ value: "$8", polarity: "affirms", canonicalText: "Linear Basic costs under $10 per user.", sentence: "Basic is under $10 per user." })).toBe("Linear Basic costs under $10 per user.");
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

describe("comparisonParts", () => {
  it("marks the differing words when the two values share most of their words", () => {
    const { ai, page } = comparisonParts("Unlimited issues on the Free plan", "250 issues on the Free plan");
    expect(ai.filter((p) => p.differs).map((p) => p.text)).toEqual(["Unlimited"]);
    expect(page.filter((p) => p.differs).map((p) => p.text)).toEqual(["250"]);
  });

  it("marks nothing when the values share few words, since every word would be red", () => {
    const { ai, page } = comparisonParts("Linear lets teams collect feedback from Intercom and Zendesk into issues", "Customer requests");
    expect(ai).toEqual([{ text: "Linear lets teams collect feedback from Intercom and Zendesk into issues", differs: false }]);
    expect(page).toEqual([{ text: "Customer requests", differs: false }]);
  });

  it("marks the differing word when each side shares exactly half its words", () => {
    const { ai, page } = comparisonParts("Free plan", "Pro plan");
    expect(ai).toEqual([
      { text: "Free", differs: true },
      { text: " plan", differs: false },
    ]);
    expect(page[0]).toEqual({ text: "Pro", differs: true });
  });

  it("doesn't count punctuation or repeated words as shared", () => {
    const { ai } = comparisonParts("$8 / user / month", "$10 / user / year");
    expect(ai.some((p) => p.differs)).toBe(false);
  });

  it("returns no runs for an empty side", () => {
    expect(comparisonParts("", "x")).toEqual({ ai: [], page: [{ text: "x", differs: false }] });
  });

  it("marks nothing when only one side shares most of its words with the other", () => {
    const { ai } = comparisonParts("Free plan", "The Free plan covers unlimited members, 250 issues and two teams");
    expect(ai.some((p) => p.differs)).toBe(false);
  });
});
