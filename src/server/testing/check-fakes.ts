/** Scripted fact-check model replies shared by pipeline tests (extraction and grouping). */
import type { ExtractedClaim } from "@/domain/claims";
import type { CheckRequest } from "@/server/llm/check-model";

export function answerIn(request: CheckRequest): string {
  return /<answer>\n([\s\S]*)\n<\/answer>/.exec(request.prompt)?.[1] ?? "";
}

/** A fake extractor: one claim per answer line naming Linear, its span the line itself. */
export function lineClaims(request: CheckRequest): { claims: ExtractedClaim[] } {
  const lines = answerIn(request).split("\n").filter((l) => l.includes("Linear"));
  return {
    claims: lines.map((line) => ({
      text: line,
      category: line.includes("$") ? "pricing" : "plans_limits",
      subject: "Linear",
      attribute: line.includes("$") ? "Basic price" : "free plan",
      value: /\$\d+/.exec(line)?.[0] ?? "available",
      polarity: "affirms",
      qualifiers: [],
      span: line,
    })),
  };
}

/** The grouping model's view: short ids in a JSON-lines data block. */
export function claimsIn(request: CheckRequest): { id: string; value: string }[] {
  const body = /<claims>\n([\s\S]*)\n<\/claims>/.exec(request.prompt)?.[1] ?? "";
  return body.split("\n").map((l) => JSON.parse(l) as { id: string; value: string });
}

/** A grouping model that groups by value, as it should. */
export function groupByValue(request: CheckRequest) {
  const byValue = new Map<string, string[]>();
  for (const c of claimsIn(request)) byValue.set(c.value, [...(byValue.get(c.value) ?? []), c.id]);
  return { groups: [...byValue].map(([value, ids]) => ({ canonicalText: `Linear: ${value}.`, claimIds: ids })) };
}

