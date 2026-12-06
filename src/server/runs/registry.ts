import "server-only";
import { errorDetail, log } from "@/server/log";

/**
 * In-process background jobs by runId, kept on globalThis so dev hot reload can't start a run twice.
 * Each stored promise already has its one `.catch`, so nothing floats.
 */
const g = globalThis as typeof globalThis & { __promptwatchRuns?: Map<string, Promise<void>> };
const jobs = (g.__promptwatchRuns ??= new Map<string, Promise<void>>());

/** Starts `job` unless this runId is already running. Returns whether it started. */
export function runJob(runId: string, job: () => Promise<void>, onError: (error: unknown) => void): boolean {
  if (jobs.has(runId)) return false;
  const promise = Promise.resolve()
    .then(job)
    .catch((error: unknown) => {
      try {
        onError(error);
      } catch (handlerError) {
        log("error", "run.on_error_failed", { runId, detail: errorDetail(handlerError) });
      }
    })
    .finally(() => jobs.delete(runId));
  jobs.set(runId, promise);
  return true;
}

/** Resolves when the run's job has finished (immediately if none is running). */
export function waitForRun(runId: string): Promise<void> {
  return jobs.get(runId) ?? Promise.resolve();
}

/** Run ids with a job in this process. */
export function activeRunIds(): string[] {
  return [...jobs.keys()];
}
