import "server-only";
import { count, eq } from "drizzle-orm";
import type { RunStatusResponse } from "@/contract/run";
import { ANSWER_STATUSES, type AnswerStatus } from "@/domain/runs";
import type { Db } from "@/server/db/client";
import { answers, runs } from "@/server/db/schema";

/** Run status, stage and answer counts for the progress header; null for an unknown run. */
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
  return { run, answers: { total, byStatus } };
}
