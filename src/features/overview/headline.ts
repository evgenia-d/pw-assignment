/** The one-line takeaway above the visibility table (rank and runner-up), for either toggle position. */
import { type VisibilityMode, type VisibilitySet, sharePercent } from "@/domain/visibility";

export function visibilityHeadline(set: VisibilitySet, names: ReadonlyMap<string, string>, brandId: string, mode: VisibilityMode): string {
  const brandRow = set.rows.find((r) => r.entityId === brandId);
  const brand = names.get(brandId) ?? "Your brand";
  const prefix = mode === "unprompted" ? "When the prompt doesn't name it, " : "";
  const brandPct = brandRow ? sharePercent(brandRow.allModels) : null;
  if (!brandRow || brandPct === null) {
    // An empty share has more than one cause (every prompt names the brand, every answer failed, the run
    // predates the entity), so the line states the fact only.
    return `No answers to count for ${brand}${mode === "unprompted" ? " among prompts that don't name it" : ""}.`;
  }

  const ranked = set.rows.flatMap((r) => {
    const pct = sharePercent(r.allModels);
    return pct === null ? [] : [{ id: r.entityId, pct }];
  });
  const start = `${prefix}${brand} is mentioned in ${brandPct}% of answers`;
  if (ranked.length <= 1) return `${start} (${brandRow.allModels.mentioned} of ${brandRow.allModels.total}).`;

  const others = ranked.filter((r) => r.id !== brandId);
  const best = others[0];
  if (!best) return `${start}.`;
  const bestName = names.get(best.id) ?? "";
  const ahead = ranked.filter((r) => r.pct > brandPct).length;

  if (ahead === 0 && best.pct === brandPct) return `${start}, tied for the most with ${bestName}.`;
  if (ahead === 0) return `${start}, the most of ${ranked.length} brands. ${bestName} is next at ${best.pct}%.`;
  return `${start}, ${ordinal(ahead + 1)} of ${ranked.length} brands. ${bestName} leads at ${best.pct}%.`;
}

function ordinal(n: number): string {
  const suffix = n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th";
  return `${n}${suffix}`;
}
