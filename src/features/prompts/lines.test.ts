import { describe, expect, it } from "vitest";
import type { AnswerClaim } from "@/contract/answer-detail";
import { claimNote, deleteImpactLine } from "./lines";

const claim = (over: Partial<AnswerClaim> = {}): AnswerClaim => ({ groupId: "g1", text: "Linear Basic costs $8.", status: "conflicting", sourcesDisagree: false, needsUpdate: false, spans: [], pageSays: { url: "https://linear.app/pricing", value: "$10" }, ...over });

describe("claimNote", () => {
  it("says what the deciding page says when its value is short", () => {
    expect(claimNote(claim(), "linear.app")).toBe("linear.app says $10");
  });

  it("says the page disagrees when its value is long or missing", () => {
    expect(claimNote(claim({ pageSays: { url: "https://linear.app/pricing", value: "x".repeat(61) } }), "linear.app")).toBe("linear.app disagrees");
    expect(claimNote(claim({ pageSays: null }), "linear.app")).toBe("A checked page disagrees");
  });

  it("says the brand's own pages disagree with each other on Needs update, not that the brand disagrees", () => {
    expect(claimNote(claim({ needsUpdate: true }), "linear.app")).toBe("linear.app pages disagree with each other");
  });

  it("names why an Inconclusive or unchecked claim has no verdict", () => {
    expect(claimNote(claim({ status: "inconclusive", pageSays: null }), "linear.app")).toBe("Not stated on any checked page");
    expect(claimNote(claim({ status: "inconclusive", pageSays: null, sourcesDisagree: true }), "linear.app")).toBe("Third-party pages disagree");
    expect(claimNote(claim({ status: "check_failed", pageSays: null }), "linear.app")).toBe("Couldn't check this claim");
  });
});

describe("deleteImpactLine", () => {
  it("says nothing else is deleted for a prompt never run", () => {
    expect(deleteImpactLine({ answers: 0, claimMentions: 0, runs: 0 })).toBe("It hasn't been run yet, so nothing else is deleted.");
  });

  it("counts answers and claim mentions in one run", () => {
    expect(deleteImpactLine({ answers: 2, claimMentions: 1, runs: 1 })).toBe("Deletes 2 answers and 1 claim mention.");
  });

  it("says the counts span every run when there is more than one (the table shows one)", () => {
    expect(deleteImpactLine({ answers: 8, claimMentions: 10, runs: 3 })).toBe("Deletes 8 answers and 10 claim mentions across 3 runs.");
  });
});
