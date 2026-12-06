/** Evidence vocabularies, shared by the schema (CHECK constraints) and the evidence and judge stages. */
export const SNAPSHOT_STATUSES = ["ok", "unavailable"] as const;
export type SnapshotStatus = (typeof SNAPSHOT_STATUSES)[number];

/** Which pages may decide an outcome: the brand's own, or a third party's. */
export const EVIDENCE_TIERS = ["own", "third_party"] as const;
export type EvidenceTier = (typeof EVIDENCE_TIERS)[number];
