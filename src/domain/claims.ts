/** Claim vocabularies, shared by the schema (CHECK constraints) and the extraction contract (Slice 4). */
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
