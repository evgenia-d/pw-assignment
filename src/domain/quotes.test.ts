import { describe, expect, it } from "vitest";
import { failedQuotes, judgePages, judgeSource, verifyQuotes } from "./quotes";

const PAGE = [
  "Basic",
  "$10 per user/month",
  "Billed yearly",
  "Business",
  "$16 per user/month",
  "Unlimited issues and file uploads for every workspace.",
  "Admin roles, private teams and guest accounts on Business.",
  "SAML SSO and SCIM are available on Enterprise only.",
].join("\n");

const supports = (text: string) => ({ text, label: "supports" as const });
const contradicts = (text: string) => ({ text, label: "contradicts" as const });
const related = (text: string) => ({ text, label: "related" as const });

describe("verifyQuotes", () => {
  it("keeps a quote that is an exact substring and stores the page's own text with its offsets", () => {
    const { verified } = verifyQuotes(PAGE, [supports("Unlimited issues and file uploads for every workspace.")]);
    expect(verified).toHaveLength(1);
    const q = verified[0];
    expect(q && PAGE.slice(q.start, q.end)).toBe(q?.text);
  });

  it("matches a line break on the page written as a space in the quote", () => {
    const { verified } = verifyQuotes(PAGE, [supports("Basic $10 per user/month Billed yearly")]);
    expect(verified[0]?.text).toBe("Basic\n$10 per user/month\nBilled yearly");
  });

  it("drops a quote that isn't on the page", () => {
    const { verified, failed } = verifyQuotes(PAGE, [contradicts("Basic costs $8 per user per month.")]);
    expect(verified).toEqual([]);
    expect(failed).toEqual([{ text: "Basic costs $8 per user per month.", label: "contradicts", reason: "not_found" }]);
  });

  it("is case-sensitive", () => {
    expect(verifyQuotes(PAGE, [supports("saml sso and scim are available on enterprise only.")]).failed[0]?.reason).toBe("not_found");
  });

  it("rejects a quote under 20 characters, even when it's on the page", () => {
    expect(verifyQuotes(PAGE, [related("Billed yearly")]).failed[0]?.reason).toBe("too_short");
  });

  it("rejects a quote over 400 characters", () => {
    const long = `${"word ".repeat(100)}end.`;
    expect(verifyQuotes(long, [supports(long)]).failed[0]?.reason).toBe("too_long");
  });

  it("keeps a repeated quote once", () => {
    const q = supports("SAML SSO and SCIM are available on Enterprise only.");
    expect(verifyQuotes(PAGE, [q, q]).verified).toHaveLength(1);
  });
});

describe("judgeSource", () => {
  it("derives the verdict from the verified quotes only", () => {
    // The contradicting quote isn't on the page, so it can't make the source Mixed.
    const judged = judgeSource(PAGE, { quotes: [supports("Basic\n$10 per user/month"), contradicts("Basic is $8 per user per month.")], sourceValues: [] }, null);
    expect(judged.verdict).toBe("supports");
    expect(judged.quotes.map((q) => q.label)).toEqual(["supports"]);
    expect(judged.dropped).toBe(1);
  });

  it("is Nothing relevant when no quote verifies", () => {
    expect(judgeSource(PAGE, { quotes: [supports("Linear was founded in 2019 in SF.")], sourceValues: [] }, null).verdict).toBe("nothing_relevant");
  });

  it("caps quotes at 3 per page, keeping supporting and contradicting quotes before related ones", () => {
    const judged = judgeSource(
      PAGE,
      {
        quotes: [
          related("Unlimited issues and file uploads for every workspace."),
          related("Admin roles, private teams and guest accounts on Business."),
          related("SAML SSO and SCIM are available on Enterprise only."),
          contradicts("Business\n$16 per user/month"),
        ],
        sourceValues: [],
      },
      null,
    );
    expect(judged.quotes).toHaveLength(3);
    expect(judged.verdict).toBe("contradicts");
    expect(judged.quotes[0]?.label).toBe("contradicts");
  });

  it("keeps a contradicting quote when 3 supporting ones would fill the cap, so the verdict stays Mixed", () => {
    const judged = judgeSource(
      PAGE,
      {
        quotes: [
          supports("Basic\n$10 per user/month"),
          supports("Business\n$16 per user/month"),
          supports("Unlimited issues and file uploads for every workspace."),
          contradicts("SAML SSO and SCIM are available on Enterprise only."),
        ],
        sourceValues: [],
      },
      null,
    );
    expect(judged.quotes).toHaveLength(3);
    expect(judged.verdict).toBe("mixed");
  });

  it("adds quotes recovered by the retry and counts only the ones still missing as dropped", () => {
    const first = { quotes: [supports("Basic costs $10 per user/month"), related("Admin roles and guests on Business.")], sourceValues: [] };
    const retry = { quotes: [supports("Basic\n$10 per user/month")], sourceValues: [] };
    const judged = judgeSource(PAGE, first, retry);
    expect(judged.quotes.map((q) => q.text)).toEqual(["Basic\n$10 per user/month"]);
    expect(judged.dropped).toBe(1);
  });

  it("counts every failed quote as dropped when the retry recovers nothing", () => {
    const first = { quotes: [supports("Basic costs $10 per user/month")], sourceValues: [] };
    expect(judgeSource(PAGE, first, { quotes: [supports("Still not on the page at all.")], sourceValues: [] }).dropped).toBe(1);
  });

  it("doesn't count a retry quote that repeats a first-pass quote as recovered", () => {
    const first = { quotes: [supports("Basic\n$10 per user/month"), related("Admin roles and guests on Business.")], sourceValues: [] };
    const judged = judgeSource(PAGE, first, { quotes: [supports("Basic\n$10 per user/month")], sourceValues: [] });
    expect(judged.quotes).toHaveLength(1);
    expect(judged.dropped).toBe(1);
  });

  it("keeps the source value as the quote's own text when it sits inside a verified quote", () => {
    const judged = judgeSource(PAGE, { quotes: [contradicts("Basic\n$10 per user/month")], sourceValues: ["$10 per user/month"] }, null);
    expect(judged.sourceValue).toBe("$10 per user/month");
  });

  it("drops a source value that isn't inside any verified quote", () => {
    // "$16" is on the page, but not in the quote the judge gave.
    const judged = judgeSource(PAGE, { quotes: [contradicts("Basic\n$10 per user/month")], sourceValues: ["$16 per user/month"] }, null);
    expect(judged.sourceValue).toBeNull();
  });

  it("drops a source value whose only quote failed verification", () => {
    const judged = judgeSource(PAGE, { quotes: [contradicts("Basic: $10 per user per month")], sourceValues: ["$10"] }, null);
    expect(judged.sourceValue).toBeNull();
  });

  it("falls back to the next source value candidate when the first doesn't verify", () => {
    const judged = judgeSource(PAGE, { quotes: [supports("Basic\n$10 per user/month")], sourceValues: ["ten dollars", "$10"] }, null);
    expect(judged.sourceValue).toBe("$10");
  });
});

describe("judgePages", () => {
  const PAGES = new Map([
    ["P1", PAGE],
    ["P2", "Linear was founded in 2019 by Karri Saarinen and Tuomas Artman."],
  ]);
  const entry = (sourceId: string, quotes: { text: string; label: "supports" | "contradicts" | "related" }[], rationale = "Because.") => ({ sourceId, quotes, sourceValue: null, rationale });

  it("gives a page the judge left out Nothing relevant with no quotes", () => {
    const { byPage } = judgePages(PAGES, [entry("P1", [supports("Basic\n$10 per user/month")])], null);
    expect(byPage.get("P2")).toMatchObject({ verdict: "nothing_relevant", quotes: [], rationale: null });
  });

  it("counts quotes under a page id that wasn't sent as dropped", () => {
    const result = judgePages(PAGES, [entry("https://linear.app/pricing", [supports("Basic\n$10 per user/month")])], null);
    expect(result.unmatched).toBe(1);
    expect(result.byPage.get("P1")?.verdict).toBe("nothing_relevant");
  });

  it("merges the quotes of a page id the judge repeated", () => {
    const { byPage } = judgePages(PAGES, [entry("P1", [supports("Basic\n$10 per user/month")]), entry("P1", [contradicts("Business\n$16 per user/month")])], null);
    expect(byPage.get("P1")?.verdict).toBe("mixed");
  });

  it("keeps the judge's rationale only for a page with a verified quote", () => {
    const { byPage } = judgePages(PAGES, [entry("P1", [supports("Basic\n$10 per user/month")], "Lists Basic."), entry("P2", [supports("Linear was founded in 2018 in SF.")], "Says 2018.")], null);
    expect(byPage.get("P1")?.rationale).toBe("Lists Basic.");
    expect(byPage.get("P2")?.rationale).toBeNull();
  });
});

describe("failedQuotes", () => {
  it("lists each first-pass quote that didn't verify with its page id and reason", () => {
    const pages = new Map([["P1", PAGE]]);
    const first = [{ sourceId: "P1", quotes: [supports("Basic\n$10 per user/month"), related("Billed yearly")], sourceValue: null, rationale: "" }];
    expect(failedQuotes(pages, first)).toEqual([{ sourceId: "P1", text: "Billed yearly", label: "related", reason: "too_short" }]);
  });
});
