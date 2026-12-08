/**
 * Deterministic markdown → plain text. The result is the one text an answer is shown, searched and
 * span-checked in (SPEC Decisions: "store a deterministic plainText"), so this must never depend on
 * anything but its input. Line breaks are kept; bullets become "• "; table rows become "a · b"; numbered lists and Perplexity
 * `[n]` markers stay as written.
 */

const FENCE = /^\s*(```|~~~)/;
const HEADING = /^\s{0,3}#{1,6}\s+/;
const BLOCKQUOTE = /^\s{0,3}>\s?/;
const BULLET = /^(\s*)[-*+]\s+/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
/** A table's header separator, e.g. "|---|:---:|". */
const TABLE_SEPARATOR = /^\s*\|?(\s*:?-{3,}:?\s*\|)+(\s*:?-{3,}:?\s*)?\|?\s*$/;
/** A table row: starts and ends with a pipe. */
const TABLE_ROW = /^\s*\|(.*)\|\s*$/;

/** Placeholder for backslash-escaped characters so emphasis stripping can't touch them. */
const ESCAPED = "\u0000";

function stripInline(line: string): string {
  const escaped: string[] = [];
  let s = line.replace(/\\([\\`*_{}[\]()#+\-.!$>~|])/g, (_m, ch: string) => {
    escaped.push(ch);
    return ESCAPED;
  });

  // Inline code first: its content is literal.
  s = s.replace(/`([^`]+)`/g, "$1");
  // Images and links → their text; the URL may hold one level of parentheses (wiki/Linear_(company)).
  // Autolinks → the URL.
  s = s.replace(/!?\[([^\]]*)\]\((?:[^()\s]|\([^()\s]*\))*(?:\s+"[^"]*")?\)/g, "$1");
  s = s.replace(/<(https?:\/\/[^>\s]+)>/g, "$1");
  // Emphasis: ** __ then * _ ; underscores only at word boundaries (max_uses stays).
  s = s.replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, "$1");
  s = s.replace(/(?<![\p{L}\p{N}_])__(?=\S)([\s\S]*?\S)__(?![\p{L}\p{N}_])/gu, "$1");
  s = s.replace(/\*(?=\S)([^*]*?\S)\*/g, "$1");
  s = s.replace(/(?<![\p{L}\p{N}_])_(?=\S)([^_]*?\S)_(?![\p{L}\p{N}_])/gu, "$1");
  s = s.replace(/~~(?=\S)([\s\S]*?\S)~~/g, "$1");

  let i = 0;
  return s.replace(new RegExp(ESCAPED, "g"), () => escaped[i++] ?? "");
}

export function toPlainText(markdown: string): string {
  const out: string[] = [];
  let inFence = false;

  for (const raw of markdown.replace(/\r\n?/g, "\n").split("\n")) {
    if (FENCE.test(raw)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      out.push(raw);
      continue;
    }
    if (RULE.test(raw) || TABLE_SEPARATOR.test(raw)) continue;
    const row = TABLE_ROW.exec(raw);
    if (row) {
      // One line per row, cells joined by " · ", so a claim in a cell still reads as a sentence fragment.
      // An escaped pipe (backslash + |) belongs to the cell; stripInline unescapes it.
      const cells = (row[1] ?? "").split(/(?<!\\)\|/).map((c) => stripInline(c.trim())).filter((c) => c !== "");
      out.push(cells.join(" · "));
      continue;
    }

    let line = raw.replace(BLOCKQUOTE, "").replace(HEADING, "");
    const bullet = BULLET.exec(line);
    if (bullet) line = `${bullet[1] ?? ""}${LIST_BULLET}${line.slice(bullet[0].length)}`;
    out.push(stripInline(line));
  }

  // A dropped rule leaves two blank lines; keep at most one.
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** How a list item starts in plain text. */
export const LIST_BULLET = "• ";

/** A sentence without the bullet its list item starts with; still a suffix of the sentence, so still on the text. */
export function withoutBullet(sentence: string): string {
  const trimmed = sentence.trimStart();
  return trimmed.startsWith(LIST_BULLET) ? trimmed.slice(LIST_BULLET.length).trimStart() : sentence;
}
