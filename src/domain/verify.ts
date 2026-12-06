/**
 * Text normalization and the exact-substring check behind every verified span and quote (SPEC "Quotes":
 * "quote = exact, case-sensitive substring after the same normalization"). Used for claim spans in an
 * answer's plainText (Slice 4) and judge quotes in page text (Slice 6).
 */

export interface Offsets {
  start: number;
  end: number;
}

const SINGLE_QUOTES = /[‘’‚‛′]/g;
const DOUBLE_QUOTES = /[“”„‟″]/g;
const DASHES = /[‐-―−]/g;
/** NFKC already maps most of these to a space; listed so the rule doesn't depend on that. */
const SPACES = /[   ]/g;

/** NFKC plus the character folds both sides of a comparison get. Never changes case. */
function fold(s: string): string {
  return s
    .normalize("NFKC")
    .replace(SINGLE_QUOTES, "'")
    .replace(DOUBLE_QUOTES, '"')
    .replace(DASHES, "-")
    .replace(SPACES, " ");
}

/**
 * The stored form of page text: folded, runs of spaces/tabs collapsed to one space, one line break kept
 * between lines (blank lines dropped), trimmed.
 */
export function normalizeText(s: string): string {
  return fold(s.replace(/\r\n?/g, "\n"))
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n\s*/g, "\n")
    .trim();
}

interface Folded {
  text: string;
  /** For each char of `text`, where its source starts and ends in the original string. */
  starts: number[];
  ends: number[];
}

/**
 * The comparison form of `s`: folded, every whitespace run (line breaks included) one space, with a map
 * back to `s`. Folded per base character plus its combining marks, so NFKC composition stays inside one
 * mapped unit and an expansion ("ﬁ" → "fi") maps every output char to its source.
 */
function foldWithMap(s: string): Folded {
  let text = "";
  const starts: number[] = [];
  const ends: number[] = [];
  for (const m of s.matchAll(/\P{M}\p{M}*|\p{M}+/gu)) {
    const start = m.index;
    const end = start + m[0].length;
    for (const ch of fold(m[0])) {
      if (/\s/.test(ch)) {
        if (text.endsWith(" ")) {
          ends[ends.length - 1] = end;
          continue;
        }
      }
      const out = /\s/.test(ch) ? " " : ch;
      text += out;
      // One map entry per UTF-16 unit: an emoji is 2 units in `text`, and indexOf counts units.
      for (let i = 0; i < out.length; i++) {
        starts.push(start);
        ends.push(end);
      }
    }
  }
  return { text, starts, ends };
}

/**
 * Where `needle` occurs in `haystack` under the shared normalization (case-sensitive; whitespace runs
 * equal; curly/straight quotes, dashes, NBSP equal), as offsets into the original `haystack`, so
 * `haystack.slice(start, end)` is the verbatim text. First occurrence; null when absent or blank.
 */
export function findExact(haystack: string, needle: string): Offsets | null {
  const n = foldWithMap(needle).text.trim();
  if (n === "") return null;
  const h = foldWithMap(haystack);
  const at = h.text.indexOf(n);
  if (at === -1) return null;
  const start = h.starts[at];
  const end = h.ends[at + n.length - 1];
  return start === undefined || end === undefined ? null : { start, end };
}
