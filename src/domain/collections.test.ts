import { describe, expect, it } from "vitest";
import { groupBy } from "./collections";

describe("groupBy", () => {
  it("keeps input order within a group and first-seen order of keys", () => {
    const rows = [{ g: "b", n: 1 }, { g: "a", n: 2 }, { g: "b", n: 3 }];
    expect([...groupBy(rows, (r) => r.g)]).toEqual([
      ["b", [{ g: "b", n: 1 }, { g: "b", n: 3 }]],
      ["a", [{ g: "a", n: 2 }]],
    ]);
  });
});
