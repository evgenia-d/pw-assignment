import "server-only";
import { and, eq } from "drizzle-orm";
import type { Db, Tx } from "@/server/db/client";
import { runs } from "@/server/db/schema";

/**
 * True while the run is still `running`. `callRecorded` checks it before every paid attempt; stages check it in their final
 * write: a run ended elsewhere (interrupted by another process's restart recovery, failed by its catch)
 * must not start paid work or get rows written after it ended.
 */
export function isRunLive(db: Db | Tx, runId: string): boolean {
  return db.select({ id: runs.id }).from(runs).where(and(eq(runs.id, runId), eq(runs.status, "running"))).get() !== undefined;
}
