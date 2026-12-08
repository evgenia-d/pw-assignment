import type { Verdict } from "@/domain/verdicts";

/** One source row, or several look-alike quiet sources folded into one row ("Nothing relevant · 12 pages"). */
export type SourceRowItem<T> = { kind: "one"; source: T } | { kind: "many"; key: string; sources: T[] };

/**
 * Folds sources that would print the same row with nothing of their own (same verdict and notes, no quote)
 * into one row. `quietKey` returns that shared key, or null for a source that has something to show.
 * A key held by only one source stays a plain row. Order follows the first source of each row.
 */
export function groupQuietRows<T>(sources: readonly T[], quietKey: (s: T) => string | null): SourceRowItem<T>[] {
  const byKey = new Map<string, T[]>();
  for (const s of sources) {
    const key = quietKey(s);
    if (key !== null) byKey.set(key, [...(byKey.get(key) ?? []), s]);
  }
  const rows: SourceRowItem<T>[] = [];
  const placed = new Set<string>();
  for (const s of sources) {
    const key = quietKey(s);
    const same = key === null ? undefined : byKey.get(key);
    if (key === null || !same || same.length < 2) rows.push({ kind: "one", source: s });
    else if (!placed.has(key)) {
      placed.add(key);
      rows.push({ kind: "many", key, sources: same });
    }
  }
  return rows;
}

/** Pages that say something about the claim, then Nothing relevant, then pages not read (null). */
const VERDICT_RANK: Record<Verdict, number> = { supports: 0, contradicts: 0, mixed: 0, nothing_relevant: 1 };
const NOT_READ_RANK = 2;

/**
 * Rows by what their pages say (see VERDICT_RANK), and within one verdict the pages with something of their
 * own (a quote or a rationale) before the folded row. Stable: ties keep the stored page order.
 */
export function orderRows<T>(rows: readonly SourceRowItem<T>[], verdictOf: (s: T) => Verdict | null): SourceRowItem<T>[] {
  const first = (r: SourceRowItem<T>) => (r.kind === "one" ? r.source : r.sources[0]);
  const rank = (r: SourceRowItem<T>) => {
    const s = first(r);
    const verdict = s === undefined ? null : verdictOf(s);
    return verdict === null ? NOT_READ_RANK : VERDICT_RANK[verdict];
  };
  return rows
    .map((row, i) => ({ row, i }))
    .sort((a, b) => rank(a.row) - rank(b.row) || Number(a.row.kind === "many") - Number(b.row.kind === "many") || a.i - b.i)
    .map(({ row }) => row);
}
