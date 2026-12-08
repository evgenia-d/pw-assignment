/**
 * Evidence vocabularies (snapshot status, page tier, why a page wasn't read), for the schema's CHECK
 * constraints and the API contract. Apart from domain/evidence.ts on purpose: that module parses HTML,
 * and the contract is imported by client components, which must not pull the parser into the browser.
 */
export const SNAPSHOT_STATUSES = ["ok", "unavailable"] as const;
export type SnapshotStatus = (typeof SNAPSHOT_STATUSES)[number];

/** Which pages may decide an outcome: the brand's own, or a third party's. */
export const EVIDENCE_TIERS = ["own", "third_party"] as const;
export type EvidenceTier = (typeof EVIDENCE_TIERS)[number];

/** Why a page couldn't be used as evidence. Stored on the snapshot; the UI shows the label. */
export const UNAVAILABLE_REASONS = [
  "invalid_url",
  "unsupported_scheme",
  "unsupported_port",
  "private_address",
  "robots",
  "too_many_redirects",
  "http_error",
  "unsupported_type",
  "too_large",
  "timeout",
  "unreachable",
  "near_empty",
  "unreadable",
] as const;
export type UnavailableReason = (typeof UNAVAILABLE_REASONS)[number];
