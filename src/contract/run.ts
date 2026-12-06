/** Request and response shapes of the run endpoints. */
import { z } from "zod";
import { ANSWER_STATUSES, RUN_STAGES, RUN_STATUSES, RUN_TRIGGERS } from "@/domain/runs";

export const errorBodySchema = z.object({ error: z.object({ code: z.string(), message: z.string() }) });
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
});
export type RunStatusResponse = z.infer<typeof runStatusResponseSchema>;
