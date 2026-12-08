import { describe, expect, it } from "vitest";
import type { WorthALook } from "@/domain/worth-a-look";
import { lineText, worthALookLines } from "./worth-a-look-lines";

const none: WorthALook = {
  conflicting: { facts: 0, answers: 0, prompts: 0, allDecidedByOwnSite: false },
  inconclusive: { facts: 0, answers: 0 },
  needsUpdate: 0,
  couldntCheck: 0,
};
const texts = (look: WorthALook, checked = 10) => worthALookLines(look, "p1", "linear.app", checked).map(lineText);

describe("worthALookLines", () => {
  it("says conflicts contradict linear.app when the own site decided every one", () => {
    const look = { ...none, conflicting: { facts: 3, answers: 7, prompts: 3, allDecidedByOwnSite: true } };
    expect(texts(look)[0]).toBe("3 facts contradict linear.app, repeated in 7 answers to 3 prompts.");
  });

  it("says conflicts contradict a checked page when a third-party page decided any", () => {
    const look = { ...none, conflicting: { facts: 3, answers: 7, prompts: 3, allDecidedByOwnSite: false } };
    expect(texts(look)[0]).toBe("3 facts contradict a checked page, repeated in 7 answers to 3 prompts.");
  });

  it("links conflicts to the filtered Claims and Prompts tabs", () => {
    const [line] = worthALookLines({ ...none, conflicting: { facts: 1, answers: 1, prompts: 1, allDecidedByOwnSite: true } }, "p1", "linear.app", 1);
    const hrefs = line?.parts.flatMap((p) => (typeof p === "string" ? [] : [p.href]));
    expect(hrefs).toEqual(["/projects/p1/claims?outcome=conflicting", "/projects/p1/prompts?show=conflicting"]);
    expect(line && lineText(line)).toBe("1 fact contradicts linear.app, repeated in 1 answer to 1 prompt.");
  });

  it("explains the empty Needs update case and leaves out lines with nothing to show", () => {
    expect(texts(none)).toEqual(["No fact contradicts linear.app.", "Needs update: none. No two linear.app pages disagree."]);
  });

  it("doesn't say no fact contradicts a page when nothing was checked", () => {
    expect(texts(none, 0)).toEqual(["Needs update: none. No two linear.app pages disagree."]);
  });

  it("adds inconclusive, Needs update and Couldn't check lines when they have a count", () => {
    expect(texts({ ...none, inconclusive: { facts: 2, answers: 5 }, needsUpdate: 1, couldntCheck: 4 }).slice(1)).toEqual([
      "2 facts aren't settled by any checked page, from 5 answers.",
      "Needs update: 1. linear.app pages disagree on 1 fact.",
      "4 facts couldn't be checked, so the score leaves them out.",
    ]);
  });
});
