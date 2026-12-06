import { describe, expect, it } from "vitest";
import type { ClaimGroupView } from "@/contract/claims";
import { filterGroups, parseFilters, sections, selectedGroup, withFilter } from "./filters";

const group = (id: string, over: Partial<ClaimGroupView> = {}): ClaimGroupView => ({
  id,
  canonicalText: `Linear claim ${id}`,
  category: "pricing",
  status: "confirmed",
  checkError: null,
  aiStatement: "$10",
  thirdPartyOnly: false,
  thirdPartyDisagrees: false,
  needsUpdate: false,
  sourcesDisagree: false,
  mentions: { total: 1, byProvider: { anthropic: 1 } },
  sources: [],
  decidedBy: [],
  pagesDisagree: [],
  thirdPartyDisagreeing: [],
  claimMentions: [],
  ...over,
});

const params = (q: string) => new URLSearchParams(q);

describe("parseFilters", () => {
  it("reads known values from the URL", () => {
    expect(parseFilters(params("outcome=conflicting&category=features&model=openai&claim=g1"))).toEqual({ outcome: "conflicting", category: "features", model: "openai", needsUpdate: false, claim: "g1" });
  });

  it("reads Needs update as its own view, ignoring any dropdown in the same URL", () => {
    expect(parseFilters(params("outcome=conflicting&category=features&model=openai&needs=update&claim=g1"))).toEqual({ outcome: null, category: null, model: null, needsUpdate: true, claim: "g1" });
  });

  it("ignores unknown values instead of filtering everything out", () => {
    expect(parseFilters(params("outcome=wrong&category=x&model=gemini&needs=1"))).toEqual({ outcome: null, category: null, model: null, needsUpdate: false, claim: null });
  });
});

describe("filterGroups", () => {
  const groups = [
    group("a", { status: "conflicting", needsUpdate: true }),
    group("b", { category: "features", mentions: { total: 2, byProvider: { openai: 2 } } }),
    group("c", { status: "check_failed" }),
  ];
  const none = parseFilters(params(""));

  it("keeps every group with no filter", () => {
    expect(filterGroups(groups, none).map((g) => g.id)).toEqual(["a", "b", "c"]);
  });

  it("filters by outcome, including Couldn't check", () => {
    expect(filterGroups(groups, { ...none, outcome: "check_failed" }).map((g) => g.id)).toEqual(["c"]);
  });

  it("filters by category", () => {
    expect(filterGroups(groups, { ...none, category: "features" }).map((g) => g.id)).toEqual(["b"]);
  });

  it("filters by model: groups that model stated at least once", () => {
    expect(filterGroups(groups, { ...none, model: "openai" }).map((g) => g.id)).toEqual(["b"]);
  });

  it("filters to Needs update", () => {
    expect(filterGroups(groups, { ...none, needsUpdate: true }).map((g) => g.id)).toEqual(["a"]);
  });
});

describe("sections", () => {
  it("orders problems first, then by mentions, and leaves out empty outcomes", () => {
    const result = sections([
      group("ok1", { mentions: { total: 1, byProvider: {} } }),
      group("ok5", { mentions: { total: 5, byProvider: {} } }),
      group("bad", { status: "conflicting", mentions: { total: 2, byProvider: {} } }),
    ]);
    expect(result.map((s) => [s.status, s.groups.map((g) => g.id), s.mentions])).toEqual([
      ["conflicting", ["bad"], 2],
      ["confirmed", ["ok5", "ok1"], 6],
    ]);
  });
});

describe("selectedGroup", () => {
  const visible = [group("a"), group("b")];
  it("is the claim in the URL when it is visible", () => {
    expect(selectedGroup(visible, "b")?.id).toBe("b");
  });
  it("falls back to the first visible claim", () => {
    expect(selectedGroup(visible, "gone")?.id).toBe("a");
    expect(selectedGroup(visible, null)?.id).toBe("a");
  });
  it("is nothing when no claim is visible", () => {
    expect(selectedGroup([], "a")).toBeNull();
  });
});

describe("withFilter", () => {
  const next = (q: string, key: Parameters<typeof withFilter>[1], value: string | null) => withFilter(params(q), key, value).toString();

  it("turning Needs update on clears outcome, category and model", () => {
    expect(next("outcome=confirmed&category=pricing&model=openai", "needs", "update")).toBe("needs=update");
  });

  it("choosing an outcome turns Needs update off", () => {
    expect(next("needs=update", "outcome", "confirmed")).toBe("outcome=confirmed");
  });

  it("choosing a category or model turns Needs update off", () => {
    expect(next("needs=update", "category", "pricing")).toBe("category=pricing");
    expect(next("needs=update", "model", "openai")).toBe("model=openai");
  });

  it("turning Needs update off leaves no filter", () => {
    expect(next("needs=update", "needs", null)).toBe("");
  });

  it("dropdowns still combine with each other", () => {
    expect(next("outcome=conflicting", "category", "pricing")).toBe("outcome=conflicting&category=pricing");
  });

  it("keeps the selected claim", () => {
    expect(next("claim=g1&outcome=confirmed", "needs", "update")).toBe("claim=g1&needs=update");
  });

  it("selecting a claim leaves the filters alone", () => {
    expect(next("needs=update", "claim", "g1")).toBe("needs=update&claim=g1");
  });
});
