import { describe, expect, it } from "vitest";
import { type StoredSource, groupVerdicts, verifyStoredSource } from "./claim-view";

const PAGE = "Pricing\nBasic\n$10 per user/month\nBusiness\n$16 per user/month\nBilled yearly";
const at = (text: string) => PAGE.indexOf(text);
const quote = (text: string, label: "supports" | "contradicts" | "related" = "supports") => ({ id: text, text, label, start: at(text), end: at(text) + text.length });

const source = (over: Partial<StoredSource> = {}): StoredSource => ({
  id: "s1",
  tier: "own",
  verdict: "supports",
  sourceValue: "$10",
  rationale: "The page lists Basic at $10.",
  quotes: [quote("Basic\n$10 per user/month")],
  ...over,
});

describe("verifyStoredSource", () => {
  it("keeps a quote whose offsets slice exactly its text", () => {
    const v = verifyStoredSource(source(), PAGE);
    expect(v.quotes).toHaveLength(1);
    expect(v).toMatchObject({ verdict: "supports", sourceValue: "$10", rationale: "The page lists Basic at $10." });
  });

  it("drops a quote whose offsets don't slice its text", () => {
    const moved = { ...quote("Basic\n$10 per user/month"), start: 0, end: 24 };
    const v = verifyStoredSource(source({ quotes: [moved] }), PAGE);
    expect(v.quotes).toEqual([]);
    expect(v.dropped).toBe(1);
  });

  it("drops a quote whose offsets run past the page", () => {
    const past = { ...quote("Basic\n$10 per user/month"), start: PAGE.length - 3, end: PAGE.length + 20 };
    expect(verifyStoredSource(source({ quotes: [past] }), PAGE).quotes).toEqual([]);
  });

  it("shows no verdict, value or rationale once no quote verifies", () => {
    const moved = { ...quote("Basic\n$10 per user/month"), start: 1, end: 25 };
    expect(verifyStoredSource(source({ quotes: [moved] }), PAGE)).toMatchObject({ verdict: "nothing_relevant", sourceValue: null, rationale: null });
  });

  it("derives the verdict from the quotes that verify, not the stored one", () => {
    const v = verifyStoredSource(source({ verdict: "mixed", quotes: [quote("Basic\n$10 per user/month"), { ...quote("$16 per user/month", "contradicts"), start: 0 }] }), PAGE);
    expect(v.verdict).toBe("supports");
  });

  it("drops a source value that isn't inside a verified quote", () => {
    expect(verifyStoredSource(source({ sourceValue: "$8" }), PAGE).sourceValue).toBeNull();
  });

  it("has no verdict for an unavailable page", () => {
    const v = verifyStoredSource(source({ verdict: null, sourceValue: null, rationale: null, quotes: [] }), null);
    expect(v).toMatchObject({ verdict: null, quotes: [] });
  });

  it("has no verdict when the page has no text, whatever was stored", () => {
    expect(verifyStoredSource(source(), null)).toMatchObject({ verdict: null, quotes: [], sourceValue: null, rationale: null });
  });
});

describe("groupVerdicts", () => {
  const own = (id: string, verdict: StoredSource["verdict"]) => ({ id, tier: "own" as const, verdict });
  const third = (id: string, verdict: StoredSource["verdict"]) => ({ id, tier: "third_party" as const, verdict });

  it("is Couldn't check for a group whose check failed, with no deciding pages", () => {
    expect(groupVerdicts("failed", [own("a", "supports")])).toEqual({ status: "check_failed", thirdPartyOnly: false, thirdPartyDisagrees: false, needsUpdate: false, sourcesDisagree: false, decidingTier: null, decidedBy: [], pagesDisagree: [], thirdPartyDisagreeing: [] });
  });

  it("is Couldn't check for a group never checked", () => {
    expect(groupVerdicts("pending", []).status).toBe("check_failed");
  });

  it("lists every own page that decided a conflict", () => {
    const v = groupVerdicts("checked", [own("a", "contradicts"), own("b", "nothing_relevant"), own("c", "mixed"), third("d", "supports")]);
    expect(v).toMatchObject({ status: "conflicting", decidingTier: "own", decidedBy: ["a", "c"], pagesDisagree: [], thirdPartyDisagrees: true, thirdPartyDisagreeing: ["d"] });
  });

  it("pairs own pages that disagree", () => {
    const v = groupVerdicts("checked", [own("a", "supports"), own("b", "contradicts")]);
    expect(v).toMatchObject({ status: "conflicting", needsUpdate: true, pagesDisagree: ["a", "b"], thirdPartyDisagreeing: [] });
  });

  it("is Confirmed third-party only when the own site is silent", () => {
    const v = groupVerdicts("checked", [own("a", "nothing_relevant"), third("d", "supports")]);
    expect(v).toMatchObject({ status: "confirmed", thirdPartyOnly: true, decidingTier: "third_party", decidedBy: ["d"] });
  });

  it("is Inconclusive with no deciding pages when nobody speaks", () => {
    expect(groupVerdicts("checked", [own("a", null), third("d", "nothing_relevant")])).toMatchObject({ status: "inconclusive", decidingTier: null, decidedBy: [] });
  });

  it("marks an Inconclusive claim whose third-party pages disagree among themselves", () => {
    expect(groupVerdicts("checked", [own("a", "nothing_relevant"), third("d", "supports"), third("e", "contradicts")])).toMatchObject({ status: "inconclusive", sourcesDisagree: true, decidingTier: null, decidedBy: [] });
  });

  it("doesn't mark an Inconclusive claim nobody spoke about", () => {
    expect(groupVerdicts("checked", [own("a", "nothing_relevant")]).sourcesDisagree).toBe(false);
  });
});
