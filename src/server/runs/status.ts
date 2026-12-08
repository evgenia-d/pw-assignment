import "server-only";
import { asc, count, eq } from "drizzle-orm";
import type { RunStatusResponse } from "@/contract/run";
import { ANSWER_STATUSES, type AnswerStatus } from "@/domain/runs";
import type { Db } from "@/server/db/client";
import { answers, prompts, runs } from "@/server/db/schema";
import { checkProgress } from "./progress";

/** Run status, stage, answer counts and (while judging) checked claims for the progress header, and every cell for the live Prompts table; null for an unknown run. */
export function getRunStatus(db: Db, runId: string): RunStatusResponse | null {
  const run = db
    .select({
      id: runs.id,
      projectId: runs.projectId,
      trigger: runs.trigger,
      status: runs.status,
      stage: runs.stage,
      errorMessage: runs.errorMessage,
      createdAt: runs.createdAt,
      startedAt: runs.startedAt,
      finishedAt: runs.finishedAt,
    })
    .from(runs)
    .where(eq(runs.id, runId))
    .get();
  if (!run) return null;

  const rows = db.select({ status: answers.status, n: count() }).from(answers).where(eq(answers.runId, runId)).groupBy(answers.status).all();
  const byStatus = Object.fromEntries(ANSWER_STATUSES.map((s) => [s, 0])) as Record<AnswerStatus, number>;
  let total = 0;
  for (const row of rows) {
    byStatus[row.status] = row.n;
    total += row.n;
  }
  const cells = db
    .select({ answerId: answers.id, promptId: answers.promptId, provider: answers.provider, modelId: answers.modelId, status: answers.status, startedAt: answers.startedAt, errorType: answers.errorType })
    .from(answers)
    .innerJoin(prompts, eq(prompts.id, answers.promptId))
    .where(eq(answers.runId, runId))
    .orderBy(asc(prompts.position), asc(answers.provider))
    .all();
  const groups = run.status === "running" && run.stage === "judge" ? checkProgress(runId) : null;
  return { run, answers: { total, byStatus }, groups, cells };
}
