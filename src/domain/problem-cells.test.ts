import { describe, expect, it } from "vitest";
import { type CellSummary, attentionGroups, cellProblem, conflictingPerAnswer, matchesShow, promptProblems } from "./problem-cells";

const ok: CellSummary = { status: "succeeded", mentionsBrand: true, conflicting: 0 };

describe("cellProblem", () => {
  it("flags an answer with a conflicting claim mention", () => {
    expect(cellProblem({ ...ok, conflicting: 2 })).toBe("conflicting");
  });

  it("flags a successful answer that doesn't mention the brand", () => {
    expect(cellProblem({ ...ok, mentionsBrand: false })).toBe("not_mentioned");
  });

  it("flags failed and interrupted answers", () => {
    expect(cellProblem({ ...ok, status: "failed" })).toBe("failed");
    expect(cellProblem({ ...ok, status: "interrupted" })).toBe("failed");
  });

  it("doesn't flag a mention with no conflicting claims (Inconclusive doesn't count)", () => {
    expect(cellProblem(ok)).toBeNull();
  });

  it("doesn't flag an answer whose brand mention count is unknown", () => {
    expect(cellProblem({ ...ok, mentionsBrand: null })).toBeNull();
  });

  it("doesn't flag a cell still queued or being asked", () => {
    expect(cellProblem({ ...ok, status: "queued", mentionsBrand: false })).toBeNull();
    expect(cellProblem({ ...ok, status: "running", mentionsBrand: false })).toBeNull();
  });
});

describe("promptProblems", () => {
  it("counts problem cells by kind", () => {
    expect(promptProblems([{ ...ok, conflicting: 1 }, { ...ok, mentionsBrand: false }, ok, { ...ok, status: "failed" }])).toEqual({
      conflicting: 1,
      notMentioned: 1,
      failed: 1,
      total: 3,
    });
  });
});

const row = (id: string, position: number, total: number) => ({ id, position, problems: { conflicting: total, notMentioned: 0, failed: 0, total } });

describe("attentionGroups", () => {
  it("puts prompts with problem cells first, most problem cells first, then prompt order", () => {
    const { needsAttention, noIssues } = attentionGroups([row("a", 0, 0), row("b", 1, 1), row("c", 2, 3), row("d", 3, 1), row("e", 4, 0)]);
    expect(needsAttention.map((r) => r.id)).toEqual(["c", "b", "d"]);
    expect(noIssues.map((r) => r.id)).toEqual(["a", "e"]);
  });
});

describe("matchesShow", () => {
  const p = { conflicting: 1, notMentioned: 0, failed: 2, total: 3 };
  it("keeps every prompt for all, and prompts with that kind of problem cell otherwise", () => {
    expect(matchesShow(p, "all")).toBe(true);
    expect(matchesShow(p, "conflicting")).toBe(true);
    expect(matchesShow(p, "not_mentioned")).toBe(false);
    expect(matchesShow(p, "failed")).toBe(true);
  });
});

describe("conflictingPerAnswer", () => {
  it("counts each answer's distinct Conflicting groups", () => {
    const status = new Map([
      ["g1", "conflicting"],
      ["g2", "conflicting"],
      ["g3", "inconclusive"],
    ]);
    const pairs = [
      { answerId: "a", groupId: "g1" },
      { answerId: "a", groupId: "g1" },
      { answerId: "a", groupId: "g2" },
      { answerId: "a", groupId: "g3" },
      { answerId: "b", groupId: "g3" },
      { answerId: "b", groupId: null },
    ];
    expect(conflictingPerAnswer(pairs, (g) => status.get(g))).toEqual(new Map([["a", 2]]));
  });
});
