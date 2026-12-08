/** Request and response shapes of the run endpoints. */
import { z } from "zod";
import { ANSWER_STATUSES, PROVIDERS, RUN_STAGES, RUN_STATUSES, RUN_TRIGGERS } from "@/domain/runs";
import { ANSWER_ERROR_TYPES } from "@/domain/answer-errors";

/** Every `error.code` the API returns: one list, so a route can't invent a code the client doesn't know. */
export const ERROR_CODES = [
  "invalid_body",
  "not_found",
  "run_active",
  "duplicate_prompt",
  "no_prompts",
  "no_run",
  "not_configured",
  "unknown_competitor",
  "foreign_host",
  "foreign_origin",
  "internal",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const errorBodySchema = z.object({ error: z.object({ code: z.enum(ERROR_CODES), message: z.string() }) });
export type ErrorBody = z.infer<typeof errorBodySchema>;

/** POST /api/projects/:id/runs. Re-check has its own endpoint (POST /api/projects/:id/recheck, no body). */
export const startRunRequestSchema = z.strictObject({ trigger: z.literal("run").optional() });
export type StartRunRequest = z.infer<typeof startRunRequestSchema>;

export const startRunResponseSchema = z.object({ runId: z.string() });
export type StartRunResponse = z.infer<typeof startRunResponseSchema>;

/** Built from ANSWER_STATUSES (an enum-keyed record needs every key), so a new status can't be left out. */
const answerCounts = z.object({
  total: z.number().int(),
  byStatus: z.record(z.enum(ANSWER_STATUSES), z.number().int()),
});

/** One prompt × model cell of a run, for the live Prompts table. */
export const liveCellSchema = z.object({
  answerId: z.string(),
  promptId: z.string(),
  provider: z.enum(PROVIDERS),
  /** The model being asked (a run may use another tier than the one shown). */
  modelId: z.string(),
  status: z.enum(ANSWER_STATUSES),
  /** When the call started ("Asking · 12s"). */
  startedAt: z.string().nullable(),
  errorType: z.enum(ANSWER_ERROR_TYPES).nullable(),
});
export type LiveCell = z.infer<typeof liveCellSchema>;

/** GET /api/runs/:id: what the header stage counter and live cells poll. */
export const runStatusResponseSchema = z.object({
  run: z.object({
    id: z.string(),
    projectId: z.string(),
    trigger: z.enum(RUN_TRIGGERS),
    status: z.enum(RUN_STATUSES),
    stage: z.enum(RUN_STAGES).nullable(),
    errorMessage: z.string().nullable(),
    createdAt: z.string(),
    startedAt: z.string().nullable(),
    finishedAt: z.string().nullable(),
  }),
  answers: answerCounts,
  /** Claim groups judged so far, while the run is in its judge stage ("Checking claims · 5/12"); else null. */
  groups: z.object({ done: z.number().int().nonnegative(), total: z.number().int().nonnegative() }).nullable(),
  /** Every cell of the run, for the live Prompts table. */
  cells: z.array(liveCellSchema),
});
export type RunStatusResponse = z.infer<typeof runStatusResponseSchema>;
