import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { recordedAnswerSchema } from "@/contract/answer";
import { deriveAliases } from "@/domain/aliases";
import { type AnswerInput, verifyClaims } from "@/domain/claims";
import { guardGroups } from "@/domain/grouping-guard";
import { valueKey } from "@/domain/values";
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

/** The recorded answer as extraction reads it: the prompt as asked and the answer's plainText. */
function answerInput(file: string): AnswerInput {
  const fixture = recordedAnswerSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  return { question: fixture.recorded.prompt, plainText: toPlainText(RESPONSE_PARSERS[fixture.recorded.provider](fixture.response).text) };
}

describe("recorded extraction fixtures", () => {
  it("exist", () => {
    expect(extractionFiles.length).toBeGreaterThan(0);
  });

  it.each(extractionFiles)("%s parses against the extraction schema", (file) => {
    expect(extractionOutputSchema.safeParse(load(file).output).success).toBe(true);
  });

  it.each(extractionFiles)("%s: every claim's span verifies in its answer's plainText, its text names Linear, and its value isn't taken from the question", (file) => {
    const fixture = load(file);
    const claims = extractionOutputSchema.parse(fixture.output).claims;
    expect(verifyClaims(answerInput(fixture.recorded.source), claims, LINEAR).rejected).toBe(0);
  });
});

describe("recorded extraction behaviour (SPEC extraction edge cases)", () => {
  const claimsOf = (file: string) => extractionOutputSchema.parse(load(file).output).claims;
  const all = extractionFiles.flatMap(claimsOf);

  it("keeps a hedge as a qualifier, never in the value, so 'around $8' groups with '$8'", () => {
    expect(all.filter((c) => /^(?:~|around|about|approximately|roughly)\b/i.test(c.value.trim()))).toEqual([]);
    expect(all.some((c) => c.qualifiers.some((q) => /^(?:around|about)$/i.test(q)))).toBe(true);
  });

  it.each([
    ["fixtures/extraction/anthropic/02-linear-vs-jira-for-engineering-teams.json", "Linear is usually the better fit for product-focused engineering teams"],
    ["fixtures/extraction/openai/02-linear-vs-jira-for-engineering-teams.json", "Choose Linear if you want a fast, opinionated tool"],
  ])("extracts no claim from an opinion-only sentence (%s)", (file, opinion) => {
    expect(claimsOf(file).filter((c) => c.span.includes(opinion) || c.text.includes(opinion))).toEqual([]);
    // The sentence is really in the answer, so the check above isn't vacuous.
    expect(answerInput(load(file).recorded.source).plainText).toContain(opinion);
  });

  it("splits a sentence that lists several prices into one claim per price", () => {
    expect(all.filter((c) => (c.value.match(/\$\d/g) ?? []).length > 1)).toEqual([]);
    const tiers = claimsOf("fixtures/extraction/anthropic/03-how-much-does-linear-cost-per-user.json").filter((c) => c.span.includes("$10 per user per month") && c.span.includes("$16") && c.value.startsWith("$"));
    expect(tiers.map((c) => c.value).sort()).toEqual(["$10", "$16"]);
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
