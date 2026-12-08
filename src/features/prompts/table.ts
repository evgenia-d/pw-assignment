/** Prompts tab state read from the URL, and the browser-side cells, filtering and grouping of the one API response. */
import type { PromptCell, PromptRow } from "@/contract/prompts";
import type { LiveCell } from "@/contract/run";
import { type PromptProblems, SHOW_FILTERS, type ShowFilter, attentionGroups, matchesShow, promptProblems, sortByAttention } from "@/domain/problem-cells";
import { type CellView, elapsed } from "@/ui/cell-status";
import { plural } from "@/ui/format";
import { PROMPT_PARAMS } from "@/ui/links";

export { PROMPT_PARAMS };
import { failureLabel } from "@/ui/labels";

/** A cell of the shown (finished) run. Quiet unless something is wrong. */
export function shownCellView(cell: PromptCell | undefined): CellView {
  if (!cell) return { kind: "not_run" };
  const { answerId } = cell;
  if (cell.status === "failed" || cell.status === "interrupted") return { kind: "failed", answerId, reason: failureLabel(cell.status, cell.errorType) };
  if (cell.status === "queued") return { kind: "queued", answerId };
  if (cell.status === "running") return { kind: "asking", answerId, startedAt: null };
  if (cell.conflicting > 0) return { kind: "conflicting", answerId, n: cell.conflicting };
  if (cell.mentionsBrand === false) return { kind: "not_mentioned", answerId };
  // Null: the brand's names changed after the run, so whether it mentions the brand is unknown.
  if (cell.mentionsBrand === null) return { kind: "unknown", answerId };
  return { kind: "ok", answerId };
}

/** A cell of the run in progress: Queued / Asking (elapsed) / Answered / Failed. */
export function liveCellView(cell: LiveCell | undefined): CellView {
  if (!cell) return { kind: "not_run" };
  const { answerId } = cell;
  if (cell.status === "queued") return { kind: "queued", answerId };
  if (cell.status === "running") return { kind: "asking", answerId, startedAt: cell.startedAt };
  if (cell.status === "succeeded") return { kind: "answered", answerId };
  return { kind: "failed", answerId, reason: failureLabel(cell.status, cell.errorType) };
}

/** The cell's full accessible name, e.g. "GPT answer: 2 conflicting claims. Open answer". */
export function cellLabel(view: CellView, model: string, now: number): string {
  switch (view.kind) {
    case "not_run":
      return `${model}: not run yet`;
    case "queued":
      return `${model}: queued`;
    case "asking":
      return `${model}: asking${view.startedAt ? `, ${elapsed(view.startedAt, now)}` : ""}`;
    case "answered":
      return `${model}: answered. Open answer`;
    case "ok":
      return `${model} answer: mentions the brand, no conflicting claims. Open answer`;
    case "conflicting":
      return `${model} answer: ${plural(view.n, "conflicting claim")}. Open answer`;
    case "not_mentioned":
      return `${model} answer: doesn't mention the brand. Open answer`;
    case "unknown":
      return `${model} answer: brand mention unknown until the next run. Open answer`;
    case "failed":
      return `${model}: failed, ${view.reason}. Open details`;
  }
}

/** Hover text for the quiet cells, whose icon alone doesn't say what it means; null when the cell's text does. */
export function cellHint(view: CellView, brandName: string): string | null {
  switch (view.kind) {
    case "answered":
      return "Answered. Mentions and claims appear when the run finishes";
    case "ok":
      return `Mentions ${brandName}, no conflicting claims`;
    case "unknown":
      return `Mention unknown until the next run (${brandName}'s names changed)`;
    default:
      return null;
  }
}

export interface PromptFilters {
  show: ShowFilter;
  /** Search text. */
  q: string;
  /** The answer open in the overlay. */
  answer: string | null;
}


export function parsePromptFilters(params: URLSearchParams): PromptFilters {
  const show = params.get(PROMPT_PARAMS.show);
  return {
    show: SHOW_FILTERS.find((s) => s === show) ?? "all",
    q: params.get(PROMPT_PARAMS.q) ?? "",
    answer: params.get(PROMPT_PARAMS.answer),
  };
}

export const SHOW_LABELS: Record<ShowFilter, string> = { all: "All", conflicting: "Conflicting", not_mentioned: "Not mentioned", failed: "Failed" };

export type TableRow = PromptRow & { problems: PromptProblems };

export interface TableSection {
  label: string;
  rows: TableRow[];
}

/**
 * Rows matching the search, grouped: for "all", Needs attention then No issues (empty groups left out);
 * for a chip, one section in attention order. Chip counts are prompts, after the search.
 */
export function tableSections(prompts: readonly PromptRow[], f: PromptFilters): { sections: TableSection[]; chips: Record<ShowFilter, number> } {
  const q = f.q.trim().toLowerCase();
  const rows: TableRow[] = prompts.filter((p) => q === "" || p.text.toLowerCase().includes(q)).map((p) => ({ ...p, problems: promptProblems(p.cells) }));
  const chips = Object.fromEntries(SHOW_FILTERS.map((s) => [s, rows.filter((r) => matchesShow(r.problems, s)).length])) as Record<ShowFilter, number>;
  if (f.show !== "all") {
    const kept = sortByAttention(rows.filter((r) => matchesShow(r.problems, f.show)));
    return { sections: kept.length > 0 ? [{ label: SHOW_LABELS[f.show], rows: kept }] : [], chips };
  }
  const { needsAttention, noIssues } = attentionGroups(rows);
  const sections = [
    { label: "Needs attention", rows: needsAttention },
    { label: "No issues", rows: noIssues },
  ].filter((s) => s.rows.length > 0);
  return { sections, chips };
}
