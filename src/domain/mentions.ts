/**
 * The deterministic mention matcher (SPEC "Mentions and visibility"): an entity is mentioned where one
 * of its aliases appears with word boundaries on both sides. Name and custom aliases match
 * case-sensitively ("linear workflow" isn't Linear); domain aliases case-insensitively. A possessive
 * ("Linear's") matches because the apostrophe is a boundary. Runs on an answer's plainText or a prompt.
 */
import type { Alias } from "./aliases";

export interface Span {
  start: number;
  end: number;
}

/** Letters, digits and underscore continue a word; anything else is a boundary. */
const NOT_AFTER_WORD = "(?<![\\p{L}\\p{N}_])";
const NOT_BEFORE_WORD = "(?![\\p{L}\\p{N}_])";

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function aliasPattern(alias: Alias): RegExp | null {
  const words = alias.text.trim().split(/\s+/).filter((w) => w !== "");
  if (words.length === 0) return null;
  // Any run of whitespace between words, so "GitHub\nProjects" in a wrapped line still matches.
  const body = words.map(escapeRegExp).join("\\s+");
  return new RegExp(`${NOT_AFTER_WORD}${body}${NOT_BEFORE_WORD}`, alias.kind === "domain" ? "giu" : "gu");
}

/** Where the entity is mentioned, in text order; overlapping matches of different aliases count once. */
export function findMentions(text: string, aliases: readonly Alias[]): Span[] {
  const spans: Span[] = [];
  for (const alias of aliases) {
    const pattern = aliasPattern(alias);
    if (!pattern) continue;
    for (const m of text.matchAll(pattern)) spans.push({ start: m.index, end: m.index + m[0].length });
  }
  spans.sort((a, b) => a.start - b.start || b.end - a.end);

  const merged: Span[] = [];
  for (const span of spans) {
    const last = merged.at(-1);
    if (last && span.start < last.end) last.end = Math.max(last.end, span.end);
    else merged.push({ ...span });
  }
  return merged;
}

export function countMentions(text: string, aliases: readonly Alias[]): number {
  return findMentions(text, aliases).length;
}

/** Ids of the entities the text names: which brands a prompt names (unprompted visibility, "Doesn't name Linear"). */
export function entitiesNamedIn(text: string, entities: readonly { id: string; aliases: readonly Alias[] }[]): Set<string> {
  return new Set(entities.filter((e) => mentionsEntity(text, e.aliases)).map((e) => e.id));
}

export function mentionsEntity(text: string, aliases: readonly Alias[]): boolean {
  return findMentions(text, aliases).length > 0;
}

/**
 * Whether an answer mentions the brand, from its stored count. No count = unknown: the brand's names changed
 * after the run and its counts were cleared (shown "—" on Overview, never as "Not mentioned").
 */
export function brandMentioned(count: number | undefined): boolean | null {
  return count === undefined ? null : count > 0;
}
