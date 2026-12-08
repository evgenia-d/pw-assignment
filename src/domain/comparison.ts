/**
 * The comparison block of a Conflicting claim (SPEC "Claims"): what the AI answers say against what the
 * deciding page says, with the differing words marked when values are long enough to stack.
 */
import type { Polarity } from "./claims";
import type { Outcome, QuoteLabel } from "./verdicts";
import { isPresenceValue, statesValue } from "./grouping-guard";

/**
 * The AI side, "AI answers say …": the group's value ("$8"), or its claim text when the value alone can't
 * stand for the fact (a yes/no value, or a denial) or isn't in the answer's verified sentence (the value is
 * the extractor's reading, so it's shown only when the answer states it).
 */
export function aiStatement(group: { value: string; polarity: Polarity; canonicalText: string; sentence: string }): string {
  if (isPresenceValue(group.value) || group.polarity === "denies") return group.canonicalText;
  return statesValue(group.sentence, group.value) ? group.value.trim() : group.canonicalText;
}

/**
 * The page side, "linear.app says …": its verified source value, else its first quote with the label that
 * decided the outcome (contradicts for a conflict, supports for a confirmation), so a Mixed page never
 * shows its agreeing quote as the opposing value. Null when nothing decides.
 */
export function pageStatement(source: { sourceValue: string | null; quotes: readonly { label: QuoteLabel; text: string }[] }, outcome: Outcome): string | null {
  if (source.sourceValue) return source.sourceValue;
  const label: QuoteLabel | null = outcome === "conflicting" ? "contradicts" : outcome === "confirmed" ? "supports" : null;
  return source.quotes.find((q) => q.label === label)?.text ?? null;
}

export interface TextPart {
  text: string;
  differs: boolean;
}

const wordKey = (word: string) => word.toLowerCase().replace(/[.,;:!?]+$/, "");
/** A token that is a word or a figure, not punctuation ("/", "—", "·") that every value shares. */
const isWord = (token: string) => /[\p{L}\p{N}]/u.test(token);

/** The distinct words of a text, as compared (case and trailing punctuation ignored, punctuation tokens left out). */
function wordKeys(text: string): Set<string> {
  return new Set(text.split(/\s+/).filter(isWord).map(wordKey));
}

/** `text` split into runs, words absent from `other` marked; whitespace and punctuation are never marked. */
export function differingWords(text: string, other: string): TextPart[] {
  const otherWords = wordKeys(other);
  const parts: TextPart[] = [];
  for (const token of text.split(/(\s+)/)) {
    if (token === "") continue;
    const differs = isWord(token) && !otherWords.has(wordKey(token));
    const last = parts[parts.length - 1];
    if (last && last.differs === differs) last.text += token;
    else parts.push({ text: token, differs });
  }
  return parts;
}

/** Share of a side's distinct words the other side must also have before differing words are marked. */
const MIN_SHARED = 0.5;

function sharedShare(text: string, other: string): number {
  const own = wordKeys(text);
  if (own.size === 0) return 0;
  const otherWords = wordKeys(other);
  return [...own].filter((w) => otherWords.has(w)).length / own.size;
}

/**
 * Both sides of a comparison as runs. Words are marked only when each side shares at least half its words
 * with the other: two unrelated statements would otherwise be marked red from end to end.
 */
export function comparisonParts(ai: string, page: string): { ai: TextPart[]; page: TextPart[] } {
  const similar = sharedShare(ai, page) >= MIN_SHARED && sharedShare(page, ai) >= MIN_SHARED;
  const whole = (text: string): TextPart[] => (text === "" ? [] : [{ text, differs: false }]);
  return similar ? { ai: differingWords(ai, page), page: differingWords(page, ai) } : { ai: whole(ai), page: whole(page) };
}

/** Longest first token still shown large as a figure ("$1,000", "99.9%"). */
const MAX_LEAD = 10;

/**
 * A value split for display: the leading figure ("$10") and its unit ("per user / month"). Only a short
 * first token with a digit counts as a figure; anything else stays whole in `lead`.
 */
export function splitLead(value: string): { lead: string; rest: string } {
  const text = value.trim();
  const match = /^(\S+)\s+([\s\S]+)$/.exec(text);
  const first = match?.[1] ?? text;
  if (first.length > MAX_LEAD || !/\d/.test(first)) return { lead: text, rest: "" };
  return { lead: first, rest: match?.[2] ?? "" };
}
