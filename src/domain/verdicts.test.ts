import { describe, expect, it } from "vitest";
import { type CheckedSource, decidedBy, decidingTier, needsUpdate, outcomeFor, thirdPartySplit, verdictFor, disagreeSides } from "./verdicts";

const own = (verdict: CheckedSource["verdict"], id = "own"): CheckedSource & { id: string } => ({ id, tier: "own", verdict });
const third = (verdict: CheckedSource["verdict"], id = "third"): CheckedSource & { id: string } => ({ id, tier: "third_party", verdict });

describe("verdictFor (per source, from verified quote labels)", () => {
  it("is Supports with a supporting quote and no contradicting one", () => {
    expect(verdictFor(["supports", "related"])).toBe("supports");
  });

  it("is Contradicts with a contradicting quote and no supporting one", () => {
    expect(verdictFor(["contradicts"])).toBe("contradicts");
  });

  it("is Mixed with both", () => {
    expect(verdictFor(["supports", "contradicts"])).toBe("mixed");
  });

  it("is Nothing relevant with only related quotes", () => {
    expect(verdictFor(["related", "related"])).toBe("nothing_relevant");
  });

  it("is Nothing relevant with no quotes", () => {
    expect(verdictFor([])).toBe("nothing_relevant");
  });

  it("keeps Supports when the page adds a condition the claim lacks (quoted as related)", () => {
    // "$10 per user/month" supports, "Billed yearly" related → still Supports (SPEC Verdicts edge case).
    expect(verdictFor(["supports", "related"])).toBe("supports");
  });
});

describe("outcomeFor (per claim group)", () => {
  it("is Confirmed when an own page supports and none contradicts", () => {
    expect(outcomeFor([own("supports"), own("nothing_relevant")])).toEqual({ outcome: "confirmed", thirdPartyOnly: false, thirdPartyDisagrees: false, needsUpdate: false });
  });

  it("is Conflicting when an own page contradicts and none supports", () => {
    expect(outcomeFor([own("contradicts"), own("nothing_relevant")]).outcome).toBe("conflicting");
  });

  it("counts an own Mixed page as conflicting", () => {
    expect(outcomeFor([own("mixed")]).outcome).toBe("conflicting");
  });

  it("is Conflicting with Needs update when own pages disagree", () => {
    expect(outcomeFor([own("supports", "a"), own("contradicts", "b")])).toEqual({ outcome: "conflicting", thirdPartyOnly: false, thirdPartyDisagrees: false, needsUpdate: true });
  });

  it("flags Needs update when one own page is Mixed and another Supports", () => {
    expect(outcomeFor([own("mixed", "a"), own("supports", "b")]).needsUpdate).toBe(true);
  });

  it("doesn't flag Needs update for a single Mixed own page (no other page to disagree with)", () => {
    expect(outcomeFor([own("mixed")]).needsUpdate).toBe(false);
  });

  it("lets the own site decide, ignoring a third-party page that disagrees, and flags the disagreement", () => {
    expect(outcomeFor([own("supports"), third("contradicts")])).toEqual({ outcome: "confirmed", thirdPartyOnly: false, thirdPartyDisagrees: true, needsUpdate: false });
  });

  it("flags a third-party page that supports a claim the own site contradicts", () => {
    expect(outcomeFor([own("contradicts"), third("supports")])).toMatchObject({ outcome: "conflicting", thirdPartyDisagrees: true });
  });

  it("doesn't flag a third-party disagreement when the own pages disagree among themselves (Needs update says it)", () => {
    expect(outcomeFor([own("supports", "a"), own("contradicts", "b"), third("supports")])).toMatchObject({ needsUpdate: true, thirdPartyDisagrees: false });
  });

  it("doesn't flag a third-party page that agrees with the own site", () => {
    expect(outcomeFor([own("supports"), third("supports")]).thirdPartyDisagrees).toBe(false);
  });

  it("is Confirmed (third-party only) when only a third-party page supports and the own site is silent", () => {
    expect(outcomeFor([own("nothing_relevant"), third("supports")])).toEqual({ outcome: "confirmed", thirdPartyOnly: true, thirdPartyDisagrees: false, needsUpdate: false });
  });

  it("is Conflicting when only a third-party page contradicts and the own site is silent", () => {
    expect(outcomeFor([own("nothing_relevant"), third("contradicts")])).toEqual({ outcome: "conflicting", thirdPartyOnly: false, thirdPartyDisagrees: false, needsUpdate: false });
  });

  it("is Inconclusive when the own site is silent and third-party pages disagree among themselves", () => {
    expect(outcomeFor([own("nothing_relevant"), third("supports", "a"), third("contradicts", "b")])).toEqual({ outcome: "inconclusive", thirdPartyOnly: false, thirdPartyDisagrees: false, needsUpdate: false });
  });

  it("is Inconclusive when the own site is silent and the only third-party page that speaks is Mixed", () => {
    expect(outcomeFor([own("nothing_relevant"), third("mixed"), third("nothing_relevant", "b")]).outcome).toBe("inconclusive");
  });

  it("is Conflicting when the own site is silent and every third-party page that speaks contradicts", () => {
    expect(outcomeFor([third("contradicts", "a"), third("nothing_relevant", "b"), third("contradicts", "c")]).outcome).toBe("conflicting");
  });

  it("lets the own site decide even when third-party pages disagree among themselves", () => {
    expect(outcomeFor([own("supports"), third("supports", "a"), third("contradicts", "b")])).toEqual({ outcome: "confirmed", thirdPartyOnly: false, thirdPartyDisagrees: true, needsUpdate: false });
  });

  it("is Inconclusive when nobody speaks", () => {
    expect(outcomeFor([own("nothing_relevant"), third("nothing_relevant")]).outcome).toBe("inconclusive");
  });

  it("is Inconclusive when every source is unavailable (unavailable is not a verdict)", () => {
    expect(outcomeFor([own(null), third(null)])).toEqual({ outcome: "inconclusive", thirdPartyOnly: false, thirdPartyDisagrees: false, needsUpdate: false });
  });

  it("is Inconclusive with no sources at all", () => {
    expect(outcomeFor([]).outcome).toBe("inconclusive");
  });

  it("ignores an unavailable own page: a supporting third-party page then decides", () => {
    expect(outcomeFor([own(null), third("supports")])).toMatchObject({ outcome: "confirmed", thirdPartyOnly: true });
  });
});

describe("decidedBy", () => {
  it("lists every own page whose verdict produced Confirmed, in list order", () => {
    const sources = [own("nothing_relevant", "a"), own("supports", "b"), own("supports", "c"), third("supports", "d")];
    expect(decidedBy(sources, "confirmed").map((s) => s.id)).toEqual(["b", "c"]);
  });

  it("lists own Contradicts and Mixed pages for Conflicting", () => {
    const sources = [own("mixed", "a"), own("contradicts", "b"), own("supports", "c")];
    expect(decidedBy(sources, "conflicting").map((s) => s.id)).toEqual(["a", "b"]);
  });

  it("lists third-party pages when the own site is silent", () => {
    const sources = [own("nothing_relevant", "a"), third("supports", "b"), third("nothing_relevant", "c")];
    expect(decidedBy(sources, "confirmed").map((s) => s.id)).toEqual(["b"]);
  });

  it("never lists a third-party page when the own site decided", () => {
    const sources = [own("supports", "a"), third("supports", "b")];
    expect(decidedBy(sources, "confirmed").map((s) => s.id)).toEqual(["a"]);
  });

  it("is empty when third-party pages disagree among themselves (Inconclusive)", () => {
    const sources = [third("supports", "a"), third("contradicts", "b")];
    expect(decidedBy(sources, outcomeFor(sources).outcome)).toEqual([]);
  });

  it("is empty for Inconclusive", () => {
    expect(decidedBy([own("nothing_relevant"), third(null)], "inconclusive")).toEqual([]);
  });

  it("lists two decisive own pages (with different values) both", () => {
    const sources = [own("contradicts", "pricing"), own("contradicts", "docs")];
    expect(decidedBy(sources, "conflicting").map((s) => s.id)).toEqual(["pricing", "docs"]);
  });
});

describe("disagreeSides", () => {
  it("puts Supports pages on the agreeing side and Contradicts or Mixed pages on the other, each in list order", () => {
    const sides = disagreeSides([own("contradicts", "a"), own("supports", "b"), own("mixed", "c"), own("supports", "d")]);
    expect(sides.agree.map((s) => s.id)).toEqual(["b", "d"]);
    expect(sides.disagree.map((s) => s.id)).toEqual(["a", "c"]);
  });
});

describe("needsUpdate", () => {
  it("lists the own pages that disagree, supporting and contradicting, in list order", () => {
    const sources = [own("contradicts", "a"), own("nothing_relevant", "b"), own("supports", "c"), third("contradicts", "d")];
    expect(needsUpdate(sources).map((s) => s.id)).toEqual(["a", "c"]);
  });

  it("is empty when the own pages agree", () => {
    expect(needsUpdate([own("supports", "a"), own("supports", "b")])).toEqual([]);
  });

  it("is empty when only a third-party page disagrees with the own site", () => {
    expect(needsUpdate([own("supports", "a"), third("contradicts", "b")])).toEqual([]);
  });
});

describe("thirdPartySplit", () => {
  it("is true when the own site is silent and third-party pages say both", () => {
    expect(thirdPartySplit([own("nothing_relevant"), third("supports", "a"), third("contradicts", "b")])).toBe(true);
  });

  it("is false when the own site speaks", () => {
    expect(thirdPartySplit([own("supports"), third("supports", "a"), third("contradicts", "b")])).toBe(false);
  });

  it("is false when the third-party pages agree", () => {
    expect(thirdPartySplit([third("contradicts", "a"), third("contradicts", "b")])).toBe(false);
  });

  it("leaves no deciding tier", () => {
    expect(decidingTier([third("supports", "a"), third("mixed", "b")])).toBeNull();
  });
});
