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
