/**
 * The comparison block of a Conflicting claim (SPEC "Claims"): what the AI answers say against what the
 * deciding page says, with the differing words marked when values are long enough to stack.
 */
import type { Polarity } from "./claims";
import type { Outcome, QuoteLabel } from "./verdicts";
import { isPresenceValue } from "./grouping-guard";

/**
 * The AI side, "AI answers say …": the group's value ("$8"), or its claim text when the value alone
 * can't stand for the fact (a yes/no value, or a denial).
 */
export function aiStatement(group: { value: string; polarity: Polarity; canonicalText: string }): string {
  if (isPresenceValue(group.value) || group.polarity === "denies") return group.canonicalText;
  return group.value.trim();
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

/** `text` split into runs, words absent from `other` marked (case and trailing punctuation ignored); whitespace is never marked. */
export function differingWords(text: string, other: string): TextPart[] {
  const otherWords = new Set(other.split(/\s+/).map(wordKey));
  const parts: TextPart[] = [];
  for (const token of text.split(/(\s+)/)) {
    if (token === "") continue;
    const differs = !/^\s+$/.test(token) && !otherWords.has(wordKey(token));
    const last = parts[parts.length - 1];
    if (last && last.differs === differs) last.text += token;
    else parts.push({ text: token, differs });
  }
  return parts;
}
