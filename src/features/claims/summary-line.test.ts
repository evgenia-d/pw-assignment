import { describe, expect, it } from "vitest";
import type { EvidenceTier } from "@/domain/evidence-vocab";
import type { Verdict } from "@/domain/verdicts";
import { citedNoteSource, summaryLine } from "./summary-line";

const page = (tier: EvidenceTier, verdict: Verdict | null, citedByCount = 0, id = `${tier}-${String(verdict)}-${String(citedByCount)}`) => ({ id, tier, verdict, citedByCount });
const group = (status: "confirmed" | "conflicting" | "inconclusive" | "check_failed", sources: ReturnType<typeof page>[], flags: { thirdPartyOnly?: boolean; sourcesDisagree?: boolean } = {}) => ({
  status,
  sources,
  thirdPartyOnly: flags.thirdPartyOnly ?? false,
  sourcesDisagree: flags.sourcesDisagree ?? false,
});

describe("summaryLine", () => {
  it("says the brand's site states a confirmed claim", () => {
    expect(summaryLine(group("confirmed", [page("own", "supports")]), "linear.app")).toBe("linear.app states this.");
  });

  it("says the brand's site doesn't mention a third-party-only claim when an own page was read", () => {
    expect(summaryLine(group("confirmed", [page("own", "nothing_relevant"), page("third_party", "supports")], { thirdPartyOnly: true }), "linear.app")).toBe(
      "linear.app doesn't mention this. If it matters, state it on your own site.",
    );
  });

  it("says no own page could be read for a third-party-only claim when none was", () => {
    expect(summaryLine(group("confirmed", [page("own", null), page("third_party", "supports")], { thirdPartyOnly: true }), "linear.app")).toBe(
      "No linear.app page could be read; third-party pages state this.",
    );
  });

  const disagreeing = [page("third_party", "supports"), page("third_party", "contradicts")];

  it("says third-party pages disagree on an Inconclusive claim the brand's site doesn't mention", () => {
    expect(summaryLine(group("inconclusive", [page("own", "nothing_relevant"), ...disagreeing], { sourcesDisagree: true }), "linear.app")).toBe(
      "linear.app doesn't mention this, and third-party pages disagree.",
    );
  });

  it("says third-party pages disagree on an Inconclusive claim when no brand page could be read", () => {
    expect(summaryLine(group("inconclusive", [page("own", null), ...disagreeing], { sourcesDisagree: true }), "linear.app")).toBe(
      "No linear.app page could be read, and third-party pages disagree.",
    );
  });

  it("says no checked page states an Inconclusive claim when some page was read", () => {
    expect(summaryLine(group("inconclusive", [page("own", "nothing_relevant"), page("third_party", null)]), "linear.app")).toBe("No checked page states this.");
  });

  it("says no checked page could be read when none was", () => {
    expect(summaryLine(group("inconclusive", [page("own", null)]), "linear.app")).toBe("No checked page could be read.");
  });

  it("has no line for Conflicting or Couldn't check (they show a comparison or the error)", () => {
    expect(summaryLine(group("conflicting", [page("own", "contradicts")]), "linear.app")).toBeNull();
    expect(summaryLine(group("check_failed", []), "linear.app")).toBeNull();
  });
});

describe("citedNoteSource", () => {
  it("names the third-party page cited by the most answers among those that support the claim", () => {
    const top = page("third_party", "supports", 3);
    expect(citedNoteSource([page("third_party", "supports", 1), top, page("third_party", "mixed", 2)])).toBe(top);
  });

  it("never names a page that contradicts the claim, however often it is cited", () => {
    const backing = page("third_party", "mixed", 1);
    expect(citedNoteSource([page("third_party", "contradicts", 5), page("third_party", "nothing_relevant", 4), backing])).toBe(backing);
  });

  it("never names the brand's own page or an uncited one", () => {
    expect(citedNoteSource([page("own", "supports", 4), page("third_party", "supports", 0)])).toBeUndefined();
  });

  it("keeps the first-cited page on a tie", () => {
    const first = page("third_party", "supports", 2, "a");
    expect(citedNoteSource([first, page("third_party", "supports", 2, "b")])).toBe(first);
  });
});
