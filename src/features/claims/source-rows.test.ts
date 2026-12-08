import { describe, expect, it } from "vitest";
import type { Verdict } from "@/domain/verdicts";
import { groupQuietRows, orderRows } from "./source-rows";

const src = (id: string, key: string | null) => ({ id, key });
const keyOf = (s: { key: string | null }) => s.key;

describe("groupQuietRows", () => {
  it("folds two or more quiet sources with the same key into one row, where the first one stood", () => {
    const rows = groupQuietRows([src("a", null), src("b", "nr"), src("c", null), src("d", "nr")], keyOf);
    expect(rows.map((r) => (r.kind === "one" ? r.source.id : r.sources.map((s) => s.id).join("+")))).toEqual(["a", "b+d", "c"]);
  });

  it("keeps a quiet source alone when nothing shares its key", () => {
    const rows = groupQuietRows([src("a", "nr"), src("b", "blocked")], keyOf);
    expect(rows.map((r) => r.kind)).toEqual(["one", "one"]);
  });

  it("never folds a source without a key", () => {
    const rows = groupQuietRows([src("a", null), src("b", null)], keyOf);
    expect(rows.map((r) => r.kind)).toEqual(["one", "one"]);
  });
});

describe("orderRows", () => {
  const v = (id: string, verdict: Verdict | null, key: string | null = null) => ({ id, verdict, key });
  const ids = (rows: ReturnType<typeof groupQuietRows<ReturnType<typeof v>>>) => rows.map((r) => (r.kind === "one" ? r.source.id : r.sources.map((s) => s.id).join("+")));

  it("puts pages that say something first, then Nothing relevant, then pages not read", () => {
    const rows = groupQuietRows([v("a", null), v("b", "nothing_relevant"), v("c", "supports"), v("d", "contradicts")], keyOf);
    expect(ids(orderRows(rows, (s) => s.verdict))).toEqual(["c", "d", "b", "a"]);
  });

  it("keeps a verdict's own rows together, ahead of its folded row", () => {
    const rows = groupQuietRows([v("a", "nothing_relevant", "nr"), v("b", "nothing_relevant"), v("c", "nothing_relevant", "nr"), v("d", "nothing_relevant")], keyOf);
    expect(ids(orderRows(rows, (s) => s.verdict))).toEqual(["b", "d", "a+c"]);
  });
});
