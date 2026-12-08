/** Prompt CRUD and GET /api/projects/:id/prompts (the Prompts tab's one call). */
import { z } from "zod";
import { ANSWER_STATUSES, PROVIDERS } from "@/domain/runs";
import { ANSWER_ERROR_TYPES } from "@/domain/answer-errors";

const count = z.number().int().nonnegative();

/** SPEC: trimmed, 10–500 chars (unique per project is checked by the server: 409). Seed prompts use it too. */
export const promptTextSchema = z.string().trim().min(10, "Use at least 10 characters.").max(500, "Use at most 500 characters.");

/** POST /api/projects/:id/prompts and PATCH /api/prompts/:id. */
export const promptRequestSchema = z.strictObject({ text: promptTextSchema });
export type PromptRequest = z.input<typeof promptRequestSchema>;

export const promptSchema = z.object({ id: z.string(), text: z.string(), position: z.number().int() });
export type PromptView = z.infer<typeof promptSchema>;

/** What deleting a prompt removes, every run included: its answers and claim mentions (distinct answer × group). */
export const promptCountsSchema = z.object({ answers: count, claimMentions: count });
export type PromptCounts = z.infer<typeof promptCountsSchema>;

/** GET /api/prompts/:id: the confirm dialog's counts; `runs` = runs those answers come from (the table shows one). */
export const promptImpactSchema = promptSchema.extend({ projectId: z.string(), ...promptCountsSchema.shape, runs: count });
export type PromptImpact = z.infer<typeof promptImpactSchema>;

/** DELETE /api/prompts/:id */
export const deletePromptResponseSchema = z.object({ deleted: promptCountsSchema });

/** One prompt × model answer in the shown run. */
export const promptCellSchema = z.object({
  provider: z.enum(PROVIDERS),
  answerId: z.string(),
  status: z.enum(ANSWER_STATUSES),
  /** Why it failed (a failure kind), or a warning on a succeeded answer ("truncated"). */
  errorType: z.enum(ANSWER_ERROR_TYPES).nullable(),
  /** Null when unknown: the brand's names changed since the run. */
  mentionsBrand: z.boolean().nullable(),
  /** Claim mentions in this answer whose group is Conflicting. */
  conflicting: count,
});
export type PromptCell = z.infer<typeof promptCellSchema>;

export const promptRowSchema = promptSchema.extend({
  /** The prompt's own text names the brand (else "Doesn't name Linear"). */
  namesBrand: z.boolean(),
  /** Its answers in the shown run; a column with no cell is "Not run yet". */
  cells: z.array(promptCellSchema),
});
export type PromptRow = z.infer<typeof promptRowSchema>;

export const promptsResponseSchema = z.object({
  /** The run shown: the latest succeeded one; null before the first. */
  run: z.object({ id: z.string(), createdAt: z.string(), finishedAt: z.string().nullable() }).nullable(),
  brand: z.object({ name: z.string(), domain: z.string() }),
  /** Models that answered in the shown run, in provider order: the table's columns. */
  providers: z.array(z.object({ provider: z.enum(PROVIDERS), modelId: z.string() })),
  /** Providers without an API key ("Perplexity isn't set up…"). */
  notConfigured: z.array(z.enum(PROVIDERS)),
  /** Every prompt of the project, in prompt order. */
  prompts: z.array(promptRowSchema),
});
export type PromptsResponse = z.infer<typeof promptsResponseSchema>;
