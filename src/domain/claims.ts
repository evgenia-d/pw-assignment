/**
 * Claim vocabularies (shared by the schema's CHECK constraints and the extraction contract) and the rules
 * applied to an extractor's output before anything is stored (SPEC "Claims").
 */
import type { Alias } from "./aliases";
import { isPresenceValue, statesValue } from "./values";
import { mentionsEntity } from "./mentions";
import { findExact, normalizeText } from "./verify";

export const CLAIM_CATEGORIES = [
  "pricing",
  "plans_limits",
  "features",
  "integrations",
  "security_compliance",
  "company_facts",
  "other",
] as const;
export type ClaimCategory = (typeof CLAIM_CATEGORIES)[number];

export const POLARITIES = ["affirms", "denies"] as const;
export type Polarity = (typeof POLARITIES)[number];

/** A claim group's fact-check progress. */
export const CHECK_STATUSES = ["pending", "checked", "failed"] as const;
export type CheckStatus = (typeof CHECK_STATUSES)[number];

/** SPEC: max 15 claims per answer. */
export const MAX_CLAIMS_PER_ANSWER = 15;

/** One claim as the extractor returns it (the contract schema mirrors this). */
export interface ExtractedClaim {
  text: string;
  category: ClaimCategory;
  subject: string;
  attribute: string;
  value: string;
  polarity: Polarity;
  qualifiers: string[];
  /** The answer sentence the claim comes from, copied verbatim. */
  span: string;
}

/** A claim whose span was found in the answer's plainText: `plainText.slice(spanStart, spanEnd)`. */
export interface VerifiedClaim extends ExtractedClaim {
  spanStart: number;
  spanEnd: number;
}

/** What one extraction reads: the prompt as asked, and the answer's plainText (the only source of facts). */
export interface AnswerInput {
  question: string;
  plainText: string;
}

export interface VerifiedClaims {
  claims: VerifiedClaim[];
  /** Dropped and counted (Claims tab footer): span not found in the answer, text doesn't name the brand, or value taken from the question. */
  rejected: number;
  /** Valid claims past the per-answer cap. */
  capped: number;
}

function cleanQualifiers(qualifiers: readonly string[]): string[] {
  return [...new Set(qualifiers.map((q) => q.trim()).filter((q) => q !== ""))];
}

/**
 * True when the question states the claim's value and the claim's own span doesn't: the fact came from the
 * question (or from another sentence about something else). Yes/no values are exempt: the question may name
 * the subject the answer affirms ("Is Linear SOC 2 compliant?" → "Yes").
 */
function valueFromQuestion(question: string, c: ExtractedClaim): boolean {
  return !isPresenceValue(c.value) && statesValue(question, c.value) && !statesValue(c.span, c.value);
}

/**
 * The extractor's claims for one answer, in order: a claim whose span isn't an exact substring of the
 * plainText, whose text doesn't name the brand (SPEC: a claim "names the brand"), or whose value only the
 * question states (the question may give a subject, never a fact) is rejected and counted; an exact duplicate (same text after normalization) is merged into the first; the rest are
 * capped at 15. Spans are stored as offsets into the plainText.
 */
export function verifyClaims(answer: AnswerInput, extracted: readonly ExtractedClaim[], brandAliases: readonly Alias[]): VerifiedClaims {
  const claims: VerifiedClaim[] = [];
  const seen = new Set<string>();
  let rejected = 0;
  let capped = 0;
  for (const c of extracted) {
    const span = findExact(answer.plainText, c.span);
    if (!span || !mentionsEntity(c.text, brandAliases) || valueFromQuestion(answer.question, c)) {
      rejected++;
      continue;
    }
    const key = normalizeText(c.text).replace(/\s+/g, " ");
    if (seen.has(key)) continue;
    seen.add(key);
    if (claims.length >= MAX_CLAIMS_PER_ANSWER) {
      capped++;
      continue;
    }
    claims.push({ ...c, qualifiers: cleanQualifiers(c.qualifiers), spanStart: span.start, spanEnd: span.end });
  }
  return { claims, rejected, capped };
}

/** The stored `claims.qualifiers` JSON column → its strings (anything else in it is ignored). */
export function parseQualifiers(json: string): string[] {
  const parsed: unknown = JSON.parse(json);
  return Array.isArray(parsed) ? parsed.filter((q): q is string => typeof q === "string") : [];
}
