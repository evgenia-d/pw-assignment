import "server-only";

/** Every tag the prompts use for a data block: text inside any block may not open or close one of them. */
const BLOCK_TAGS = ["question", "answer", "claims", "claim", "page", "failed_quotes"] as const;
const BLOCK_TAG = new RegExp(`<(/?)(${BLOCK_TAGS.join("|")})(?![\\w-])`, "gi");

/**
 * Untrusted text (answers, claims, pages) wrapped in a tag the instructions name as data. Any opening or
 * closing tag of a block kind inside the text is defused (`</answer` → `<\/answer`, `<page` → `<\page`), so
 * the text can't end its own block early and pose as instructions, nor fake another page or claim. Other
 * `<` are left alone: the judge's quotes must match the page text verbatim.
 */
export function dataBlock(tag: (typeof BLOCK_TAGS)[number], text: string, attributes: Record<string, string> = {}): string {
  const attrs = Object.entries(attributes)
    .map(([k, v]) => ` ${k}="${v.replaceAll('"', "&quot;")}"`)
    .join("");
  return `<${tag}${attrs}>\n${text.replace(BLOCK_TAG, (_m, slash: string, name: string) => (slash ? `<\\/${name}` : `<\\${name}`))}\n</${tag}>`;
}
