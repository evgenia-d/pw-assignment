import { describe, expect, it } from "vitest";
import type { Provider } from "./runs";
import { type VisibilityAnswer, formatShare, sharePercent, visibility } from "./visibility";

const BRAND = "linear";
const JIRA = "jira";
const providers: Provider[] = ["anthropic", "openai"];

function ans(provider: Provider, mentioned: string[], opts: { failed?: boolean; promptNames?: string[]; scanned?: string[] } = {}): VisibilityAnswer {
  const scanned = opts.failed ? [] : (opts.scanned ?? [BRAND, JIRA]);
  return {
    provider,
    succeeded: !opts.failed,
    mentionCounts: new Map(scanned.map((id) => [id, mentioned.includes(id) ? 1 : 0])),
    promptNames: new Set(opts.promptNames ?? []),
  };
}

const run = (answers: VisibilityAnswer[], mode: "all" | "unprompted" = "all") =>
  visibility({ brandId: BRAND, entityIds: [BRAND, JIRA], providers, answers }, mode);

const row = (set: ReturnType<typeof run>, id: string) => {
  const r = set.rows.find((x) => x.entityId === id);
  if (!r) throw new Error(`no row ${id}`);
  return r;
};
const cell = (set: ReturnType<typeof run>, id: string, provider: Provider) => row(set, id).byProvider.find((c) => c.provider === provider)?.share;

describe("visibility", () => {
  it("counts per model: answers mentioning the entity over successful answers", () => {
    const set = run([ans("anthropic", [BRAND]), ans("anthropic", []), ans("openai", [BRAND, JIRA])]);
    expect(cell(set, BRAND, "anthropic")).toEqual({ mentioned: 1, total: 2 });
    expect(cell(set, BRAND, "openai")).toEqual({ mentioned: 1, total: 1 });
    expect(cell(set, JIRA, "anthropic")).toEqual({ mentioned: 0, total: 2 });
  });

  it("sums the All-models column across models", () => {
    const set = run([ans("anthropic", [BRAND]), ans("anthropic", []), ans("openai", [BRAND, JIRA])]);
    expect(row(set, BRAND).allModels).toEqual({ mentioned: 2, total: 3 });
    expect(row(set, JIRA).allModels).toEqual({ mentioned: 1, total: 3 });
  });

  it("leaves failed answers out of every denominator", () => {
    const set = run([ans("anthropic", [BRAND]), ans("anthropic", [], { failed: true })]);
    expect(cell(set, BRAND, "anthropic")).toEqual({ mentioned: 1, total: 1 });
    expect(row(set, BRAND).allModels).toEqual({ mentioned: 1, total: 1 });
  });

  it("gives a model with 0 successful answers an empty share shown as —", () => {
    const set = run([ans("anthropic", [BRAND]), ans("openai", [], { failed: true })]);
    const share = cell(set, BRAND, "openai");
    expect(share).toEqual({ mentioned: 0, total: 0 });
    expect(share && sharePercent(share)).toBeNull();
    expect(share && formatShare(share)).toBe("—");
  });

  it("keeps a column for every model passed in, in order", () => {
    const set = run([ans("openai", [BRAND])]);
    expect(row(set, BRAND).byProvider.map((c) => c.provider)).toEqual(["anthropic", "openai"]);
  });

  it("leaves an answer out of an entity's denominator when it wasn't scanned for it (added after the run)", () => {
    const set = run([ans("anthropic", [BRAND], { scanned: [BRAND] }), ans("anthropic", [JIRA])]);
    expect(row(set, JIRA).allModels).toEqual({ mentioned: 1, total: 1 });
    expect(row(set, BRAND).allModels).toEqual({ mentioned: 1, total: 2 });
  });

  it("unprompted: drops answers whose prompt names that entity, per entity", () => {
    const answers = [ans("anthropic", [BRAND, JIRA], { promptNames: [JIRA] }), ans("anthropic", [BRAND]), ans("anthropic", [BRAND], { promptNames: [BRAND] })];
    const set = run(answers, "unprompted");
    expect(row(set, JIRA).allModels).toEqual({ mentioned: 0, total: 2 });
    expect(row(set, BRAND).allModels).toEqual({ mentioned: 2, total: 2 });
  });

  it("all prompts: counts answers whatever the prompt names", () => {
    const set = run([ans("anthropic", [BRAND], { promptNames: [BRAND] })]);
    expect(row(set, BRAND).allModels).toEqual({ mentioned: 1, total: 1 });
  });

  it("counts successful answers missing the brand", () => {
    const set = run([ans("anthropic", [BRAND]), ans("anthropic", [JIRA]), ans("openai", []), ans("openai", [], { failed: true })]);
    expect(set.brandMissing).toBe(2);
  });

  it("unprompted: counts missing answers only among prompts that don't name the brand", () => {
    const set = run([ans("anthropic", [], { promptNames: [BRAND] }), ans("anthropic", [])], "unprompted");
    expect(set.brandMissing).toBe(1);
  });

  it("sorts rows by All-models share, ties keeping entity order, empty shares last", () => {
    const set = visibility(
      {
        brandId: BRAND,
        entityIds: [BRAND, "notion", JIRA, "new"],
        providers,
        answers: [
          { provider: "anthropic", succeeded: true, mentionCounts: new Map([[BRAND, 1], ["notion", 0], [JIRA, 1]]), promptNames: new Set() },
          { provider: "anthropic", succeeded: true, mentionCounts: new Map([[BRAND, 0], ["notion", 1], [JIRA, 1]]), promptNames: new Set() },
        ],
      },
      "all",
    );
    expect(set.rows.map((r) => r.entityId)).toEqual([JIRA, BRAND, "notion", "new"]);
  });
});

describe("sharePercent and formatShare", () => {
  it("rounds to a whole percent", () => {
    expect(sharePercent({ mentioned: 2, total: 3 })).toBe(67);
  });

  it("formats x/n (p%)", () => {
    expect(formatShare({ mentioned: 7, total: 8 })).toBe("7/8 (88%)");
  });
});
