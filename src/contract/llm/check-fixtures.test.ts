import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { recordedAnswerSchema } from "@/contract/answer";
import { deriveAliases } from "@/domain/aliases";
import { verifyClaims } from "@/domain/claims";
import { guardGroups, valueKey } from "@/domain/grouping-guard";
import { toPlainText } from "@/domain/plain-text";
import { RESPONSE_PARSERS } from "@/server/providers/parsers";
import { z } from "zod";
import { extractionOutputSchema } from "./extraction";
import { groupingInputClaimSchema, groupingOutputSchema } from "./grouping";
import { judgeOutputSchema } from "./judge";
import { recordedCheckSchema } from "./recorded";


const extractionFiles = readdirSync("fixtures/extraction", { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .flatMap((d) => readdirSync(join("fixtures/extraction", d.name)).filter((f) => f.endsWith(".json")).map((f) => join("fixtures/extraction", d.name, f)));

const LINEAR = deriveAliases({ name: "Linear", domain: "linear.app" });

function load(file: string) {
  return recordedCheckSchema.parse(JSON.parse(readFileSync(file, "utf8")));
}

function answerPlainText(file: string): string {
  const fixture = recordedAnswerSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  return toPlainText(RESPONSE_PARSERS[fixture.recorded.provider](fixture.response).text);
}

describe("recorded extraction fixtures", () => {
  it("exist", () => {
    expect(extractionFiles.length).toBeGreaterThan(0);
  });

  it.each(extractionFiles)("%s parses against the extraction schema", (file) => {
    expect(extractionOutputSchema.safeParse(load(file).output).success).toBe(true);
  });

  it.each(extractionFiles)("%s: every claim's span verifies in its answer's plainText and its text names Linear", (file) => {
    const fixture = load(file);
    const claims = extractionOutputSchema.parse(fixture.output).claims;
    expect(verifyClaims(answerPlainText(fixture.recorded.source), claims, LINEAR).rejected).toBe(0);
  });
});

describe("recorded grouping fixture", () => {
  const fixture = load("fixtures/grouping/run.json");
  const input = z.array(groupingInputClaimSchema).parse(fixture.input);

  it("parses against the grouping schema", () => {
    expect(groupingOutputSchema.safeParse(fixture.output).success).toBe(true);
  });

  it("after the guard, every claim is in exactly one group and no group mixes values or polarity", () => {
    const { groups } = groupingOutputSchema.parse(fixture.output);
    const guarded = guardGroups(groups, input.map((c) => ({ ...c, category: "other" as const })));
    const ids = guarded.flatMap((g) => g.claimIds);
    expect(ids.sort()).toEqual(input.map((c) => c.id).sort());
    const byId = new Map(input.map((c) => [c.id, c]));
    for (const g of guarded) {
      const keys = new Set(g.claimIds.map((id) => `${byId.get(id)?.polarity ?? ""}|${valueKey(byId.get(id)?.value ?? "")}`));
      expect(keys.size).toBe(1);
    }
  });
});

const judgeFiles = readdirSync("fixtures/judge/linear").filter((f) => f.endsWith(".json")).map((f) => join("fixtures/judge/linear", f));

describe("recorded judge fixtures", () => {
  it("exist", () => {
    expect(judgeFiles.length).toBeGreaterThan(0);
  });

  it.each(judgeFiles)("%s parses against the judge schema", (file) => {
    expect(judgeOutputSchema.safeParse(load(file).output).success).toBe(true);
  });
});
