/** GET /api/answers/:id: one answer for the overlay sheet. */
import { z } from "zod";
import { GROUP_STATUSES } from "@/domain/claim-view";
import { ANSWER_STATUSES, PROVIDERS } from "@/domain/runs";
import { SOURCE_TYPES } from "@/domain/url";
import { ANSWER_ERROR_TYPES, ANSWER_WARNING_TYPES } from "@/domain/answer-errors";

const count = z.number().int().nonnegative();
const spanSchema = z.object({ start: count, end: count });

/** One claim mention of this answer: its group's status, and its spans in this answer. */
export const answerClaimSchema = z.object({
  groupId: z.string(),
  /** The answer's own claim text (the group's first claim in this answer). */
  text: z.string(),
  status: z.enum(GROUP_STATUSES),
  /** Inconclusive because third-party pages disagree among themselves (the own site is silent). */
  sourcesDisagree: z.boolean(),
  /** Conflicting with the brand's own pages disagreeing among themselves (Needs update). */
  needsUpdate: z.boolean(),
  /** Offsets into `plainText` of this answer's claims in the group, bounds-checked. */
  spans: z.array(spanSchema),
  /** For Conflicting: the page that decided it and its value ("linear.app says $10"); value null = no short value. */
  pageSays: z.object({ url: z.string(), value: z.string().nullable() }).nullable(),
});
export type AnswerClaim = z.infer<typeof answerClaimSchema>;

export const answerDetailSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  runId: z.string(),
  promptId: z.string(),
  provider: z.enum(PROVIDERS),
  modelId: z.string(),
  status: z.enum(ANSWER_STATUSES),
  /** Why it failed, or a warning (the UI shows its label). The stored message is the same fixed text. */
  errorType: z.enum(ANSWER_ERROR_TYPES).nullable(),
  /** Every warning on a succeeded answer (cut off, unreadable sources, search failed); empty otherwise. */
  warnings: z.array(z.enum(ANSWER_WARNING_TYPES)),
  retries: count,
  searches: count.nullable(),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  /** The prompt as asked (answers keep a snapshot; prompts are edited in place). */
  promptText: z.string(),
  /** The prompt's text has changed since this answer ("Prompt edited since this run"). */
  promptEdited: z.boolean(),
  plainText: z.string().nullable(),
  brand: z.object({ name: z.string(), domain: z.string() }),
  /** Where `plainText` names the brand, with its current names. */
  brandSpans: z.array(spanSchema),
  /** Stored mention count > 0; null when unknown (the brand's names changed since). */
  mentionsBrand: z.boolean().nullable(),
  /** Competitors the answer names (the "Names Jira, Monday" line). */
  competitorsNamed: z.array(z.string()),
  /** Claim extraction failed for this answer, so it has no claims to show. */
  extractFailed: z.boolean(),
  /** Null until the answer's run has finished successfully (claims are checked at the end of a run). */
  claims: z.array(answerClaimSchema).nullable(),
  /** http(s) only, in citation order. */
  citations: z.array(z.object({ id: z.string(), url: z.string(), title: z.string().nullable(), sourceType: z.enum(SOURCE_TYPES) })),
});
export type AnswerDetail = z.infer<typeof answerDetailSchema>;
