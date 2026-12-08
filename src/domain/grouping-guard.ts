/**
 * The grouping guard (SPEC +A6): the grouping model proposes groups, code makes sure no group mixes
 * claims with different values or polarity, or, for yes/no values ("has a free plan" = attribute
 * "free plan", value "yes"), different attributes. Over-splitting is preferred: an extra duplicate row is
 * harmless, a wrong merge ("$8" with "$10") hides an error.
 */
import type { ClaimCategory, Polarity } from "./claims";
import { isPresenceValue, statesValue, valueKey } from "./values";
import { normalizeText } from "./verify";

export interface GroupableClaim {
  id: string;
  text: string;
  attribute: string;
  value: string;
  polarity: Polarity;
  category: ClaimCategory;
}

/** What the grouping model returns per group (the contract schema mirrors this). */
export interface ProposedGroup {
  canonicalText: string;
  claimIds: string[];
}

export interface Group extends ProposedGroup {
  category: ClaimCategory;
}

/** Negation words: a canonical text with one can flip what the group affirms, so it isn't trusted. */
const NEGATION = /(?<![\p{L}\p{N}])(?:not|no|never|none|without|lacks?|doesn't|don't|isn't|aren't|can't|cannot|won't)(?![\p{L}\p{N}])/u;

/**
 * The model's canonical text, kept only when it states the group's fact (the value, or for yes/no values the
 * attribute) and has no negation; otherwise the first claim's own text. The grouper must never "correct" a
 * group (members say $8, canonical text says $10; members say SAML SSO, canonical text says SCIM). A denying
 * group always keeps its first claim's text: whether a rewrite still denies can't be checked by words.
 */
function canonicalFor(proposed: string, first: GroupableClaim): string {
  if (first.polarity === "denies") return first.text;
  if (NEGATION.test(normalizeText(proposed).toLowerCase())) return first.text;
  const fact = isPresenceValue(first.value) ? first.attribute : first.value;
  return statesValue(proposed, fact) ? proposed : first.text;
}

/** What may be left of an attribute once its value is taken out, for the value to say only "it has it". */
const GENERIC_REST = /^(?:compliance|compliant|certification|certified|support|integrations?)?$/;

/**
 * True when the value only repeats its attribute (value "SOC 2 Type II", attribute "SOC 2 Type II compliance"):
 * it says "it has it". Taking the value out of the attribute must leave nothing or one generic word, so a
 * value that is only part of the attribute ("SOC 2" of "SOC 2 Type II compliance"), a list item ("GitHub" of
 * "GitHub and GitLab integrations") or one of two prices ("from $8 to $10") stays apart. A yes/no value
 * ("no" in "no-code") is never rewritten.
 */
function repeatsAttribute(claim: GroupableClaim): boolean {
  if (isPresenceValue(claim.value) || !statesValue(claim.attribute, claim.value)) return false;
  const rest = normalizeText(claim.attribute).toLowerCase().replace(/\s+/g, " ").replace(valueKey(claim.value), " ").trim();
  return GENERIC_REST.test(rest);
}

/**
 * What must match for two claims to share a group: polarity and value, plus the attribute when the value is
 * yes/no. A value that only repeats its attribute keys as "yes".
 */
function key(claim: GroupableClaim): string {
  const value = repeatsAttribute(claim) ? "yes" : valueKey(claim.value);
  const attribute = isPresenceValue(value) ? normalizeText(claim.attribute).toLowerCase().replace(/\s+/g, " ") : "";
  return `${claim.polarity}\u0000${value}\u0000${attribute}`;
}

function soloGroup(claim: GroupableClaim): Group {
  return { canonicalText: claim.text, claimIds: [claim.id], category: claim.category };
}

/**
 * Proposed groups → final groups. Each claim ends up in exactly one group: unknown ids are ignored, a
 * claim listed twice stays in its first group, a claim left out gets its own group. A group whose
 * claims differ in value or polarity (or attribute, for yes/no values) is split by that key, and each part then uses its first
 * claim's text, since the model's canonical text may state the other value. A one-claim group keeps the
 * claim's own text. Any other unsplit group keeps the model's canonical text only if it states the group's value.
 */
export function guardGroups(proposed: readonly ProposedGroup[], claims: readonly GroupableClaim[]): Group[] {
  const byId = new Map(claims.map((c) => [c.id, c]));
  const placed = new Set<string>();
  const groups: Group[] = [];

  for (const group of proposed) {
    const members: GroupableClaim[] = [];
    for (const id of group.claimIds) {
      const claim = byId.get(id);
      if (!claim || placed.has(id)) continue;
      placed.add(id);
      members.push(claim);
    }
    const parts = new Map<string, GroupableClaim[]>();
    for (const m of members) {
      const k = key(m);
      parts.set(k, [...(parts.get(k) ?? []), m]);
    }
    const split = parts.size > 1;
    for (const part of parts.values()) {
      const first = part[0];
      if (!first) continue;
      // A one-claim group has nothing to summarize: the claim's own text keeps conditions a rewrite can drop.
      const own = split || part.length === 1;
      groups.push({ canonicalText: own ? first.text : canonicalFor(group.canonicalText, first), claimIds: part.map((m) => m.id), category: first.category });
    }
  }

  for (const claim of claims) {
    if (!placed.has(claim.id)) groups.push(soloGroup(claim));
  }
  return groups;
}

/** The fallback when grouping fails: every claim is its own group (SPEC: users always see claims). */
export function ungrouped(claims: readonly GroupableClaim[]): Group[] {
  return claims.map(soloGroup);
}
