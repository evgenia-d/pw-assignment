import "server-only";

/**
 * Untrusted text (answers, claims, pages) wrapped in a tag the instructions name as data. A closing tag
 * inside the text is defused (`</answer` → `<\/answer`) so the text can't end its own block early and
 * pose as instructions. Shared with the judge prompt (Slice 6).
 */
export function dataBlock(tag: string, text: string, attributes: Record<string, string> = {}): string {
  const attrs = Object.entries(attributes)
    .map(([k, v]) => ` ${k}="${v.replaceAll('"', "&quot;")}"`)
    .join("");
  const closing = new RegExp(`</(${tag})`, "gi");
  return `<${tag}${attrs}>\n${text.replace(closing, "<\\/$1")}\n</${tag}>`;
}
