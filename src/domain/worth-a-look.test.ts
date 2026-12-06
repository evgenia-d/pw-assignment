import { describe, expect, it } from "vitest";
import { type LookGroup, type LookMention, worthALook } from "./worth-a-look";

const group = (id: string, over: Partial<LookGroup> = {}): LookGroup => ({ id, status: "confirmed", decidingTier: "own", needsUpdate: false, ...over });
const mention = (answerId: string, promptId: string, groupId: string): LookMention => ({ answerId, promptId, groupId });

describe("worthALook", () => {
  it("counts conflicting facts and the distinct answers and prompts that repeat them", () => {
    const groups = [group("g1", { status: "conflicting" }), group("g2", { status: "conflicting" }), group("g3")];
    const mentions = [mention("a1", "p1", "g1"), mention("a2", "p1", "g1"), mention("a2", "p1", "g2"), mention("a3", "p2", "g2"), mention("a4", "p3", "g3")];
    expect(worthALook(groups, mentions).conflicting).toEqual({ facts: 2, answers: 3, prompts: 2, allDecidedByOwnSite: true });
  });

  it("says a conflict was decided by the own site only when every conflict was", () => {
    const groups = [group("g1", { status: "conflicting" }), group("g2", { status: "conflicting", decidingTier: "third_party" })];
    expect(worthALook(groups, [mention("a1", "p1", "g1"), mention("a2", "p2", "g2")]).conflicting.allDecidedByOwnSite).toBe(false);
  });

  it("leaves out a fact with no claim mention left, as Claims does", () => {
    const groups = [group("g1", { status: "conflicting" }), group("g2", { status: "conflicting", decidingTier: "third_party", needsUpdate: true }), group("g3", { status: "check_failed" })];
    expect(worthALook(groups, [mention("a1", "p1", "g1")])).toEqual({
      conflicting: { facts: 1, answers: 1, prompts: 1, allDecidedByOwnSite: true },
      inconclusive: { facts: 0, answers: 0 },
      needsUpdate: 0,
      couldntCheck: 0,
    });
  });

  it("counts inconclusive facts and the answers that state them", () => {
    const groups = [group("g1", { status: "inconclusive", decidingTier: null }), group("g2", { status: "inconclusive", decidingTier: null })];
    const mentions = [mention("a1", "p1", "g1"), mention("a1", "p1", "g2"), mention("a2", "p2", "g2")];
    expect(worthALook(groups, mentions).inconclusive).toEqual({ facts: 2, answers: 2 });
  });

  it("counts facts on which the own pages disagree", () => {
    const groups = [group("g1", { status: "conflicting", needsUpdate: true }), group("g2"), group("g3", { status: "conflicting", needsUpdate: true })];
    expect(worthALook(groups, ["g1", "g2", "g3"].map((g) => mention("a1", "p1", g))).needsUpdate).toBe(2);
  });

  it("counts facts that couldn't be checked apart from the outcomes", () => {
    const groups = [group("g1", { status: "check_failed", decidingTier: null }), group("g2")];
    const result = worthALook(groups, [mention("a1", "p1", "g1")]);
    expect(result.couldntCheck).toBe(1);
    expect(result.conflicting.facts).toBe(0);
    expect(result.inconclusive.facts).toBe(0);
  });

  it("returns zeros for a run with no claims", () => {
    expect(worthALook([], [])).toEqual({
      conflicting: { facts: 0, answers: 0, prompts: 0, allDecidedByOwnSite: false },
      inconclusive: { facts: 0, answers: 0 },
      needsUpdate: 0,
      couldntCheck: 0,
    });
  });
});
