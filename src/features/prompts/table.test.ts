import { describe, expect, it } from "vitest";
import type { PromptCell, PromptRow } from "@/contract/prompts";
import { promptsHref } from "@/ui/links";
import { cellHint, cellLabel, liveCellView, parsePromptFilters, shownCellView, tableSections } from "./table";

const cell = (over: Partial<PromptCell> = {}): PromptCell => ({ provider: "anthropic", answerId: "a1", status: "succeeded", errorType: null, mentionsBrand: true, conflicting: 0, ...over });
const row = (id: string, position: number, cells: PromptCell[], text = `Prompt ${id} about Linear`): PromptRow => ({ id, text, position, namesBrand: true, cells });

describe("shownCellView", () => {
  it("is Not run yet without an answer", () => {
    expect(shownCellView(undefined)).toEqual({ kind: "not_run" });
  });

  it("shows conflicts, misses and failures, and a quiet check otherwise", () => {
    expect(shownCellView(cell({ conflicting: 2 }))).toEqual({ kind: "conflicting", answerId: "a1", n: 2 });
    expect(shownCellView(cell({ mentionsBrand: false }))).toEqual({ kind: "not_mentioned", answerId: "a1" });
    expect(shownCellView(cell({ status: "failed", errorType: "rate_limit" }))).toEqual({ kind: "failed", answerId: "a1", reason: "Rate limited" });
    expect(shownCellView(cell({ status: "interrupted" }))).toEqual({ kind: "failed", answerId: "a1", reason: "Interrupted" });
    expect(shownCellView(cell())).toEqual({ kind: "ok", answerId: "a1" });
  });

  it("shows an answer whose brand count was cleared as unknown, never as mentioning the brand", () => {
    expect(shownCellView(cell({ mentionsBrand: null }))).toEqual({ kind: "unknown", answerId: "a1" });
  });

  it("still shows conflicts on an answer whose brand count was cleared", () => {
    expect(shownCellView(cell({ mentionsBrand: null, conflicting: 1 }))).toEqual({ kind: "conflicting", answerId: "a1", n: 1 });
  });
});

describe("liveCellView", () => {
  const live = { answerId: "a1", promptId: "p1", provider: "openai" as const, modelId: "gpt-6-luna", startedAt: "2026-12-06T10:00:00.000Z", errorType: null };
  it("follows the cell through Queued, Asking, Answered and Failed", () => {
    expect(liveCellView({ ...live, status: "queued" })).toEqual({ kind: "queued", answerId: "a1" });
    expect(liveCellView({ ...live, status: "running" })).toEqual({ kind: "asking", answerId: "a1", startedAt: live.startedAt });
    expect(liveCellView({ ...live, status: "succeeded" })).toEqual({ kind: "answered", answerId: "a1" });
    expect(liveCellView({ ...live, status: "failed", errorType: "timeout" })).toEqual({ kind: "failed", answerId: "a1", reason: "Timed out" });
  });
});

describe("cellLabel", () => {
  it("says the model and what is wrong, for screen readers", () => {
    expect(cellLabel({ kind: "conflicting", answerId: "a", n: 2 }, "GPT", 0)).toBe("GPT answer: 2 conflicting claims. Open answer");
    expect(cellLabel({ kind: "not_run" }, "GPT", 0)).toBe("GPT: not run yet");
    expect(cellLabel({ kind: "unknown", answerId: "a" }, "GPT", 0)).toBe("GPT answer: brand mention unknown until the next run. Open answer");
    expect(cellLabel({ kind: "asking", answerId: "a", startedAt: "2026-12-06T10:00:00.000Z" }, "GPT", Date.parse("2026-12-06T10:00:12.000Z"))).toBe("GPT: asking, 12s");
  });
});

describe("cellHint", () => {
  it("explains only the cells shown as a bare icon or dash", () => {
    expect(cellHint({ kind: "ok", answerId: "a" }, "Linear")).toBe("Mentions Linear, no conflicting claims");
    expect(cellHint({ kind: "unknown", answerId: "a" }, "Linear")).toBe("Mention unknown until the next run (Linear's names changed)");
    expect(cellHint({ kind: "conflicting", answerId: "a", n: 2 }, "Linear")).toBeNull();
  });
});

describe("parsePromptFilters", () => {
  it("reads ?show, ?q and ?answer, ignoring an unknown show", () => {
    expect(parsePromptFilters(new URLSearchParams("show=failed&q=jira&answer=x"))).toEqual({ show: "failed", q: "jira", answer: "x" });
    expect(parsePromptFilters(new URLSearchParams("show=nope"))).toEqual({ show: "all", q: "", answer: null });
  });
});

describe("promptsHref", () => {
  it("builds links the Prompts tab parses back to the same filter", () => {
    for (const show of ["not_mentioned", "failed", "conflicting"] as const) {
      expect(parsePromptFilters(new URL(promptsHref("p1", show), "http://x").searchParams).show).toBe(show);
    }
  });
});

describe("tableSections", () => {
  const rows = [
    row("a", 0, [cell()]),
    row("b", 1, [cell({ conflicting: 1 }), cell({ provider: "openai", mentionsBrand: false })]),
    row("c", 2, [cell({ status: "failed" })]),
    row("d", 3, [], "Jira or Monday?"),
  ];

  it("groups Needs attention (most problem cells first) then No issues", () => {
    const { sections } = tableSections(rows, { show: "all", q: "", answer: null });
    expect(sections.map((s) => [s.label, s.rows.map((r) => r.id)])).toEqual([
      ["Needs attention", ["b", "c"]],
      ["No issues", ["a", "d"]],
    ]);
  });

  it("counts prompts per chip and filters by the chosen one", () => {
    const { chips, sections } = tableSections(rows, { show: "not_mentioned", q: "", answer: null });
    expect(chips).toEqual({ all: 4, conflicting: 1, not_mentioned: 1, failed: 1 });
    expect(sections).toEqual([{ label: "Not mentioned", rows: [expect.objectContaining({ id: "b" })] }]);
  });

  it("searches prompt text case-insensitively", () => {
    const { sections, chips } = tableSections(rows, { show: "all", q: "JIRA", answer: null });
    expect(sections.flatMap((s) => s.rows.map((r) => r.id))).toEqual(["d"]);
    expect(chips.all).toBe(1);
  });
});
