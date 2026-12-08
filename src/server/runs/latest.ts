import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { ACTIVE_RUN_STATUSES, FINISHED_RUN_STATUSES } from "@/domain/runs";
import type { Db, Tx } from "@/server/db/client";
import { runs } from "@/server/db/schema";

type RunRow = typeof runs.$inferSelect;

/**
 * The run every tab shows: the newest succeeded one (SPEC: metrics use the latest succeeded run, so a
 * run in progress or one that failed never replaces finished results). One lookup on
 * runs_project_status_created_idx.
 */
export function latestSucceededRun(db: Db | Tx, projectId: string): RunRow | undefined {
  return db
    .select()
    .from(runs)
    .where(and(eq(runs.projectId, projectId), eq(runs.status, "succeeded")))
    .orderBy(desc(runs.createdAt))
    .limit(1)
    .get();
}

/** The newest run that has ended, whatever its status. */
export function latestFinishedRun(db: Db | Tx, projectId: string): RunRow | undefined {
  return db
    .select()
    .from(runs)
    .where(and(eq(runs.projectId, projectId), inArray(runs.status, [...FINISHED_RUN_STATUSES])))
    .orderBy(desc(runs.createdAt))
    .limit(1)
    .get();
}

/** The project's queued or running run (at most one, enforced by the database). */
export function activeRun(db: Db | Tx, projectId: string): RunRow | undefined {
  return db
    .select()
    .from(runs)
    .where(and(eq(runs.projectId, projectId), inArray(runs.status, [...ACTIVE_RUN_STATUSES])))
    .get();
}

/**
 * 409 for a write that would change what an active run reads (a prompt delete, a settings save): run inside
 * the write's IMMEDIATE transaction, so a run being created and the write take turns.
 */
export function refuseWhileRunning(tx: Tx, projectId: string, action: string): { ok: false; status: 409; code: "run_active"; message: string } | null {
  return activeRun(tx, projectId) ? { ok: false, status: 409, code: "run_active", message: `A run is in progress. ${action} when it finishes.` } : null;
}
