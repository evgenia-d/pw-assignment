import "server-only";

export interface CheckProgress {
  done: number;
  total: number;
}

/**
 * Claim groups judged so far, by runId, for the header's "Checking claims · 5/12". In memory: the judge
 * writes every verdict in one transaction at the end, so the database can't tell how far it got. Kept on
 * globalThis like the job registry; a run never outlives its process (restart marks it interrupted).
 */
const g = globalThis as typeof globalThis & { __promptwatchCheckProgress?: Map<string, CheckProgress> };
const progress = (g.__promptwatchCheckProgress ??= new Map<string, CheckProgress>());

export function startCheckProgress(runId: string, total: number): void {
  progress.set(runId, { done: 0, total });
}

export function countChecked(runId: string): void {
  const p = progress.get(runId);
  if (p) progress.set(runId, { done: Math.min(p.done + 1, p.total), total: p.total });
}

export function checkProgress(runId: string): CheckProgress | null {
  return progress.get(runId) ?? null;
}

export function clearCheckProgress(runId: string): void {
  progress.delete(runId);
}
