/**
 * Prompts table rules (SPEC Definitions "Problem cell", UI "Prompts"): which cells are problems, and the
 * "Needs attention" order. Inconclusive claims are not a problem (confirmed with the user 2026-12-05).
 */
import type { AnswerStatus } from "./runs";

export interface CellSummary {
  status: AnswerStatus;
  /** Null when the count is unknown (the brand's names changed since the run, so its mention rows were cleared). */
  mentionsBrand: boolean | null;
  /** Claim mentions in this answer whose group is Conflicting. */
  conflicting: number;
}

/**
 * Conflicting claim mentions per answer: distinct groups among the answer's claims whose status is
 * Conflicting. Answers with none are left out.
 */
export function conflictingPerAnswer(pairs: readonly { answerId: string; groupId: string | null }[], statusOf: (groupId: string) => string | undefined): Map<string, number> {
  const seen = new Set<string>();
  const counts = new Map<string, number>();
  for (const { answerId, groupId } of pairs) {
    if (groupId === null || statusOf(groupId) !== "conflicting") continue;
    const key = `${answerId}\u0000${groupId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    counts.set(answerId, (counts.get(answerId) ?? 0) + 1);
  }
  return counts;
}

export const CELL_PROBLEMS = ["conflicting", "not_mentioned", "failed"] as const;
export type CellProblem = (typeof CELL_PROBLEMS)[number];

/** ≥1 Conflicting claim mention, a successful answer without the brand, or a failed/interrupted answer. */
export function cellProblem(cell: CellSummary): CellProblem | null {
  if (cell.status === "failed" || cell.status === "interrupted") return "failed";
  if (cell.status !== "succeeded") return null;
  if (cell.conflicting > 0) return "conflicting";
  if (cell.mentionsBrand === false) return "not_mentioned";
  return null;
}

export interface PromptProblems {
  conflicting: number;
  notMentioned: number;
  failed: number;
  total: number;
}

export function promptProblems(cells: readonly CellSummary[]): PromptProblems {
  const kinds = cells.map(cellProblem);
  const n = (k: CellProblem) => kinds.filter((x) => x === k).length;
  return { conflicting: n("conflicting"), notMentioned: n("not_mentioned"), failed: n("failed"), total: kinds.filter((x) => x !== null).length };
}

/** Most problem cells first, then prompt order. */
function byAttention<T extends { position: number; problems: PromptProblems }>(a: T, b: T): number {
  return b.problems.total - a.problems.total || a.position - b.position;
}

/** "Needs attention" (≥1 problem cell, sorted by problem count then prompt order), then "No issues" in prompt order. */
export function attentionGroups<T extends { position: number; problems: PromptProblems }>(rows: readonly T[]): { needsAttention: T[]; noIssues: T[] } {
  return {
    needsAttention: rows.filter((r) => r.problems.total > 0).sort(byAttention),
    noIssues: rows.filter((r) => r.problems.total === 0).sort((a, b) => a.position - b.position),
  };
}

/** Filter chips: All / Conflicting / Not mentioned / Failed (a chip's count is the prompts it keeps). */
export const SHOW_FILTERS = ["all", ...CELL_PROBLEMS] as const;
export type ShowFilter = (typeof SHOW_FILTERS)[number];

export function matchesShow(problems: PromptProblems, show: ShowFilter): boolean {
  if (show === "all") return true;
  if (show === "conflicting") return problems.conflicting > 0;
  if (show === "not_mentioned") return problems.notMentioned > 0;
  return problems.failed > 0;
}

/** A filtered list keeps the attention order (problems first). */
export function sortByAttention<T extends { position: number; problems: PromptProblems }>(rows: readonly T[]): T[] {
  return [...rows].sort(byAttention);
}
