/**
 * Aliases derived from an entity's name and domain, so users configure nothing and matching stays deterministic.
 * Name aliases match case-sensitively ("linear workflow" isn't Linear); domain aliases case-insensitively.
 */
/** The tracked brand and the competitors it is compared with. */
export const ENTITY_KINDS = ["brand", "competitor"] as const;
export type EntityKind = (typeof ENTITY_KINDS)[number];

export const ALIAS_KINDS = ["name", "domain", "custom"] as const;
export type AliasKind = (typeof ALIAS_KINDS)[number];

export interface Alias {
  text: string;
  kind: AliasKind;
}

export function deriveAliases(entity: { name: string; domain: string | null }): Alias[] {
  const aliases: Alias[] = [{ text: entity.name.trim(), kind: "name" }];
  const domain = entity.domain?.trim().toLowerCase().replace(/^www\./, "");
  if (domain) aliases.push({ text: domain, kind: "domain" });
  return aliases;
}

/** Derived aliases plus the user's "other names" (custom, matched case-sensitively); blanks and repeats dropped. */
export function buildAliases(entity: { name: string; domain: string | null; otherNames: readonly string[] }): Alias[] {
  const aliases = deriveAliases(entity);
  const seen = new Set(aliases.map((a) => a.text));
  for (const raw of entity.otherNames) {
    const text = raw.trim();
    if (text === "" || seen.has(text)) continue;
    seen.add(text);
    aliases.push({ text, kind: "custom" });
  }
  return aliases;
}
