/**
 * Finds strings that look like an API key, so a file that gets committed (the seed run) can be refused
 * before it is written. Shapes: Anthropic `sk-ant-…`, OpenAI `sk-…` / `sk-proj-…`, Perplexity `pplx-…`,
 * `Bearer …`, and a masked key a provider error echoes (`sk-proj-****abcd`). An unmasked match needs a word boundary before it, 20+ key characters and at least one digit, so
 * slugs like "task-management-software" or "sk-something-very-long" don't count.
 */
const KEY_SHAPES = [
  /\b(?:sk-(?:ant-|proj-)?|pplx-)(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{20,}/,
  /\bBearer\s+(?=[A-Za-z0-9._~+/-]*\d)[A-Za-z0-9._~+/-]{20,}/,
  // A masked key a provider error echoes ("sk-proj-****abcd"): still part of a real key.
  /\b(?:sk-(?:ant-|proj-)?|pplx-)[A-Za-z0-9_-]*\*{3,}[A-Za-z0-9_-]*/,
];

/** A short, safe-to-print prefix of the first key-like string, or null when there is none. */
export function findKeyLike(text: string, secrets: readonly string[] = []): string | null {
  if (secrets.some((s) => s.length > 0 && text.includes(s))) return "a configured API key";
  for (const shape of KEY_SHAPES) {
    const match = shape.exec(text)?.[0];
    if (match) return `${match.slice(0, 12)}…`;
  }
  return null;
}
