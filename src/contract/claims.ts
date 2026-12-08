/** GET /api/projects/:id/claims (the Claims tab's one call) and GET /api/snapshots/:id. */
import { z } from "zod";
import { GROUP_STATUSES } from "@/domain/claim-view";
import { CLAIM_CATEGORIES } from "@/domain/claims";
import { EVIDENCE_TIERS, UNAVAILABLE_REASONS } from "@/domain/evidence-vocab";
import { PROVIDERS } from "@/domain/runs";
import { SOURCE_TYPES } from "@/domain/url";
import { QUOTE_LABELS, VERDICTS } from "@/domain/verdicts";

const count = z.number().int().nonnegative();

/** A quote verified at read time: `snapshot.text.slice(start, end) === text`. */
export const quoteSchema = z.object({ id: z.string(), text: z.string(), label: z.enum(QUOTE_LABELS), start: count, end: count });
export type QuoteView = z.infer<typeof quoteSchema>;

/** One page checked for a group. `verdict` null = the page was unavailable (`unavailableReason` says why). */
export const sourceSchema = z.object({
  id: z.string(),
  snapshotId: z.string(),
  url: z.string(),
  finalUrl: z.string().nullable(),
  tier: z.enum(EVIDENCE_TIERS),
  sourceType: z.enum(SOURCE_TYPES),
  verdict: z.enum(VERDICTS).nullable(),
  unavailableReason: z.enum(UNAVAILABLE_REASONS).nullable(),
  /** How many characters of the page the judge read ("Only the first 15,000…"); null = the whole page. */
  checkedChars: count.nullable(),
  /** Only when it is an exact substring of one of `quotes`. */
  sourceValue: z.string().nullable(),
  /** Only when a quote verified (it is model text about the page). */
  rationale: z.string().nullable(),
  citedByCount: count,
  quotes: z.array(quoteSchema),
});
export type SourceView = z.infer<typeof sourceSchema>;

/** One claim mention: a distinct (answer, group) pair, with the answer sentence the claim came from. */
export const claimMentionSchema = z.object({
  answerId: z.string(),
  provider: z.enum(PROVIDERS),
  modelId: z.string(),
  promptText: z.string(),
  /** The claim's source span: `answer.plainText.slice(spanStart, spanEnd)`. */
  sentence: z.string(),
  /** Pages checked for this group that this answer cites (http(s) only). */
  cites: z.array(z.object({ url: z.string() })),
});
export type ClaimMention = z.infer<typeof claimMentionSchema>;

export const claimGroupSchema = z.object({
  id: z.string(),
  canonicalText: z.string(),
  category: z.enum(CLAIM_CATEGORIES),
  /** The outcome, or "check_failed" when the judge failed ("Couldn't check"). */
  status: z.enum(GROUP_STATUSES),
  checkError: z.string().nullable(),
  /** What the AI answers say ("$8", or the claim text for yes/no claims and denials). */
  aiStatement: z.string(),
  thirdPartyOnly: z.boolean(),
  thirdPartyDisagrees: z.boolean(),
  needsUpdate: z.boolean(),
  /** Inconclusive because the own site is silent and third-party pages disagree among themselves. */
  sourcesDisagree: z.boolean(),
  mentions: z.object({ total: count, byProvider: z.partialRecord(z.enum(PROVIDERS), count) }),
  /** In evidence-list order: own pages first, then third-party pages most-cited first. */
  sources: z.array(sourceSchema),
  /** Source ids under "Decided by" (the comparison uses the first). Empty for Inconclusive and Couldn't check. */
  decidedBy: z.array(z.string()),
  /** Own-page source ids that disagree ("Your pages disagree"). Empty unless `needsUpdate`. */
  pagesDisagree: z.array(z.string()),
  /** Third-party source ids that say the opposite of the own site's decision (note "disagrees with <domain>"). */
  thirdPartyDisagreeing: z.array(z.string()),
  claimMentions: z.array(claimMentionSchema),
});
export type ClaimGroupView = z.infer<typeof claimGroupSchema>;

export const claimsResponseSchema = z.object({
  /** The run shown: the latest succeeded one; null before the first. */
  run: z
    .object({
      id: z.string(),
      createdAt: z.string(),
      finishedAt: z.string().nullable(),
      groupingFailed: z.boolean(),
      /** Claims rejected at extraction (span not in the answer, or not about the brand). */
      claimsRejected: count,
      /** Judge quotes dropped because they couldn't be verified on the page. */
      quotesDropped: count,
    })
    .nullable(),
  brand: z.object({ name: z.string(), domain: z.string() }),
  /** Models that answered in the run, in provider order (the model filter). */
  providers: z.array(z.object({ provider: z.enum(PROVIDERS), modelId: z.string() })),
  groups: z.array(claimGroupSchema),
});
export type ClaimsResponse = z.infer<typeof claimsResponseSchema>;

export const snapshotResponseSchema = z.object({
  id: z.string(),
  url: z.string(),
  finalUrl: z.string().nullable(),
  fetchedAt: z.string(),
  truncated: z.boolean(),
  /** Null when the page was unavailable. */
  text: z.string().nullable(),
  unavailableReason: z.enum(UNAVAILABLE_REASONS).nullable(),
});
export type SnapshotResponse = z.infer<typeof snapshotResponseSchema>;
