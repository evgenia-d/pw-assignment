/**
 * How claim values are compared (SPEC "Grouping", "Claims"): one normalization shared by the grouping guard,
 * the claim check and the comparison, so "around $8" and "$8" are the same value everywhere.
 */
import { normalizeText } from "./verify";

/** Hedges the extractor should have put in qualifiers; dropped here so "around $8" groups with "$8". */
const LEADING_HEDGE = /^(?:~\s*|(?:around|about|approximately|approx\.?|roughly|circa)\s+)/;

/** The value as the guard compares it: normalized, lowercase, no leading hedge or trailing punctuation. */
export function valueKey(value: string): string {
  return normalizeText(value)
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(LEADING_HEDGE, "")
    .replace(/[.,;:!]+$/, "")
    .trim();
}

/** Values that only say "it has it": the fact is in the attribute, so the canonical text is checked against that. */
const PRESENCE_VALUES = new Set(["yes", "no"]);

/** True for "yes"/"no" values, whose fact is in the attribute ("has a free plan"). */
export function isPresenceValue(value: string): boolean {
  return PRESENCE_VALUES.has(valueKey(value));
}

/**
 * True when `text` states `value` as a whole token ("$8" in "costs $8/user", not in "costs $80"),
 * under the same normalization as the guard's value key.
 */
export function statesValue(text: string, value: string): boolean {
  const v = valueKey(value);
  if (v === "") return false;
  const t = normalizeText(text).toLowerCase().replace(/\s+/g, " ");
  const escaped = v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "u").test(t);
}
