/**
 * Page HTML → the normalized text that is stored as a snapshot and that judge quotes are verified in
 * (SPEC "Evidence pages" + "Quotes"). Pure: same HTML, same text.
 *
 * Cleaning (SPEC, settled 2026-12-05): strip script/style/template/noscript/svg/nav/header/footer; block
 * elements → line breaks; table cells end with " | "; a space between adjacent inline elements; an inline
 * element repeating its immediate sibling's text is dropped (Linear renders prices and buttons twice for
 * responsive layouts: "$10 per user/month$10 per user/month").
 */
import * as cheerio from "cheerio";
import { normalizeText } from "./verify";

/** SPEC: text capped at 40k characters per page, flagged "truncated". */
export const MAX_PAGE_CHARS = 40_000;
/**
 * Below this many characters a page is treated as near-empty (JS-rendered shell, consent wall) and marked
 * unavailable. Linear's pages are 3–9k characters; a JS shell is usually under 100.
 */
export const MIN_PAGE_CHARS = 200;
/**
 * Deeper pages are refused as unreadable. cheerio's `.text()` recurses (stack overflow from ~4,000 levels)
 * and descendant selectors get quadratic with depth (200,000 nested spans fit in 2 MB and take minutes).
 * Real pages nest well under 100 levels.
 */
export const MAX_NESTING_DEPTH = 512;

const REMOVED = "script,style,template,noscript,svg,nav,header,footer,head";
const BLOCK = new Set(
  "address,article,aside,blockquote,br,dd,details,div,dl,dt,figcaption,figure,form,h1,h2,h3,h4,h5,h6,hgroup,hr,li,main,ol,p,pre,section,summary,table,tbody,tfoot,thead,tr,ul".split(","),
);
const CELL = new Set(["td", "th"]);

/** The parts of a parsed node these rules read (cheerio doesn't re-export its DOM types). */
interface DomNode {
  type: string;
  prev: DomNode | null;
  name?: string;
  data?: string;
  children?: DomNode[];
}

function isInline(node: DomNode | null): boolean {
  return node?.type === "tag" && node.name !== undefined && !BLOCK.has(node.name) && !CELL.has(node.name);
}

/** The deepest element nesting under `root` (html = 1), measured without recursion. */
function nestingDepth(root: { children?: DomNode[] }): number {
  let max = 0;
  const stack: [{ children?: DomNode[] }, number][] = [[root, 0]];
  for (let item = stack.pop(); item; item = stack.pop()) {
    const [node, depth] = item;
    for (const child of node.children ?? []) {
      if (child.type === "tag" || child.type === "script" || child.type === "style") {
        max = Math.max(max, depth + 1);
        if (max > MAX_NESTING_DEPTH) return max;
        stack.push([child, depth + 1]);
      }
    }
  }
  return max;
}

/** The previous sibling, skipping whitespace-only text (indentation between tags). */
function previousNode(node: DomNode): DomNode | null {
  let prev = node.prev;
  while (prev?.type === "text" && (prev.data ?? "").trim() === "") prev = prev.prev;
  return prev;
}

/** The page's normalized text, or null when the page is too deeply nested to read safely. */
export function htmlToText(html: string): { text: string; truncated: boolean } | null {
  const $ = cheerio.load(html);
  const root = $.root().get(0);
  if (!root || nestingDepth(root) > MAX_NESTING_DEPTH) return null;
  $(REMOVED).remove();

  const elements = () => $("body *").toArray();
  type El = ReturnType<typeof elements>[number];
  const squash = (el: El) => $(el).text().replace(/\s+/g, " ").trim();
  // Responsive duplicates first, while siblings still hold their original text. Reverse document order so
  // a run of three copies drops two (each compares with a sibling that is still there).
  for (const el of elements().reverse()) {
    // Only an inline element directly after another (whitespace between them allowed); `.prev()` is then
    // that same sibling element.
    if (!isInline(el) || !isInline(previousNode(el))) continue;
    const prev = $(el).prev().get(0);
    const text = squash(el);
    if (prev && text !== "" && text === squash(prev)) $(el).remove();
  }

  for (const el of elements()) {
    if (BLOCK.has(el.name)) $(el).prepend("\n").append("\n");
    else if (CELL.has(el.name)) $(el).append(" | ");
    else if (isInline(previousNode(el))) $(el).prepend(" ");
  }

  const text = normalizeText($("body").text());
  if (text.length <= MAX_PAGE_CHARS) return { text, truncated: false };
  return { text: cutText(text, MAX_PAGE_CHARS), truncated: true };
}

/**
 * At most the first `max` characters of `text` (a prefix, so offsets into it are offsets into `text`). Cut
 * at the last whitespace before `max` when there is one in the last tenth, so a number isn't cut in two
 * ("$10" sent as "$1" would verify as a quote); never on half a surrogate pair.
 */
export function cutText(text: string, max: number): string {
  if (text.length <= max) return text;
  let cut = max;
  if (!/\s/.test(text.charAt(cut))) {
    const space = text.slice(0, cut).search(/\s\S*$/);
    if (space >= max * 0.9) cut = space;
  }
  const last = text.charCodeAt(cut - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut -= 1;
  return text.slice(0, cut).trimEnd();
}
