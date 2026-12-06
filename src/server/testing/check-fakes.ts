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


export interface SeenPage {
  id: string;
  url: string;
  text: string;
}

/** The pages a judge request sends: the cached own bundle first, then the cited pages. */
export function pagesIn(request: CheckRequest): SeenPage[] {
  const all = `${request.cachedPrompt ?? ""}\n${request.prompt}`;
  return [...all.matchAll(/<page id="([^"]+)" url="([^"]+)">\n([\s\S]*?)\n<\/page>/g)].map((m) => ({ id: m[1] ?? "", url: m[2] ?? "", text: m[3] ?? "" }));
}

/** The claim sentence a judge request checks (first line of its <claim> block). */
export function claimIn(request: CheckRequest): string {
  return /<claim>\n([^\n]*)/.exec(request.prompt)?.[1] ?? "";
}

/**
 * A judge that reads plan prices the way it should: on a page with a "Basic" line followed by a price
 * line, it quotes both lines; supports when the price matches the claim's "$N", contradicts otherwise.
 * Pages without that pattern, and claims without a price, get nothing.
 */
export function judgeBasicPrice(request: CheckRequest) {
  const claimed = /\$\d+/.exec(claimIn(request))?.[0];
  if (!claimed) return { sources: [] };
  const sources = pagesIn(request).flatMap((page) => {
    const lines = page.text.split("\n");
    const at = lines.findIndex((l, i) => l === "Basic" && /^\$\d+/.test(lines[i + 1] ?? ""));
    const price = lines[at + 1];
    if (at === -1 || price === undefined) return [];
    const supports = new RegExp(`^\\${claimed}\\b`).test(price);
    return [{ sourceId: page.id, quotes: [{ text: `Basic\n${price}`, label: supports ? "supports" : "contradicts" }], sourceValue: price, rationale: `The page lists Basic at ${price}.` }];
  });
  return { sources };
}

/** A judge reply with nothing to say about any page (every group Inconclusive). */
export const NO_QUOTES = { sources: [] };
