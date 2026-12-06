import { describe, expect, it } from "vitest";
import type { VisibilitySet } from "@/domain/visibility";
import { visibilityHeadline } from "./headline";

const names = new Map([
  ["l", "Linear"],
  ["j", "Jira"],
  ["n", "Notion"],
]);
const set = (rows: [string, number, number][]): VisibilitySet => ({
  rows: rows.map(([entityId, mentioned, total]) => ({ entityId, allModels: { mentioned, total }, byProvider: [] })),
  brandMissing: 0,
});

describe("visibilityHeadline", () => {
  it("names the runner-up when the brand leads", () => {
    expect(visibilityHeadline(set([["l", 21, 23], ["j", 18, 23], ["n", 9, 23]]), names, "l", "all")).toBe(
      "Linear is mentioned in 91% of answers, the most of 3 brands. Jira is next at 78%.",
    );
  });

  it("names the leader and the brand's rank when it trails", () => {
    expect(visibilityHeadline(set([["j", 18, 23], ["l", 9, 23], ["n", 3, 23]]), names, "l", "unprompted")).toBe(
      "When the prompt doesn't name it, Linear is mentioned in 39% of answers, 2nd of 3 brands. Jira leads at 78%.",
    );
  });

  it("says tied when the brand shares the top share", () => {
    expect(visibilityHeadline(set([["l", 1, 2], ["j", 1, 2]]), names, "l", "all")).toBe("Linear is mentioned in 50% of answers, tied for the most with Jira.");
  });

  it("gives the fraction when there are no competitors", () => {
    expect(visibilityHeadline(set([["l", 21, 23]]), names, "l", "all")).toBe("Linear is mentioned in 91% of answers (21 of 23).");
  });

  it("doesn't rank on an empty share", () => {
    expect(visibilityHeadline(set([["l", 0, 0], ["j", 1, 2]]), names, "l", "unprompted")).toBe("No answers to count for Linear among prompts that don't name it.");
  });
});
