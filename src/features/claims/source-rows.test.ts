import { describe, expect, it } from "vitest";
import { groupQuietRows } from "./source-rows";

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
