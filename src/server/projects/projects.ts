import "server-only";
import { and, asc, count, eq, max, min } from "drizzle-orm";
import type { CreateProjectInput, ProjectHeader, ProjectListResponse } from "@/contract/project";
import { FAILED_RUN_STATUSES, type RunStatus } from "@/domain/runs";
import { normalizeUrl } from "@/domain/url";
import { type Db, transaction } from "@/server/db/client";
import { answers, evidenceUrls, projects, prompts, runs } from "@/server/db/schema";
import { listedClaimGroupCount } from "@/server/read/claims";
import { activeRun, latestFinishedRun, latestSucceededRun } from "@/server/runs/latest";
import { insertEntity } from "./entities";

function isFailedStatus(status: RunStatus): status is (typeof FAILED_RUN_STATUSES)[number] {
  return (FAILED_RUN_STATUSES as readonly RunStatus[]).includes(status);
}

export function listProjects(db: Db): ProjectListResponse {
  const rows = db.select().from(projects).orderBy(asc(projects.createdAt)).all();
  // Each project's newest succeeded run, in one query (runs_project_status_created_idx).
  const latest = db
    .select({ projectId: runs.projectId, createdAt: max(runs.createdAt).as("latest_created_at") })
    .from(runs)
    .where(eq(runs.status, "succeeded"))
    .groupBy(runs.projectId)
    .as("latest");
  const finished = new Map(
    db
      .select({ projectId: runs.projectId, finishedAt: runs.finishedAt })
      .from(runs)
      .innerJoin(latest, and(eq(latest.projectId, runs.projectId), eq(latest.createdAt, runs.createdAt)))
      .where(eq(runs.status, "succeeded"))
      .all()
      .map((r) => [r.projectId, r.finishedAt]),
  );
  return {
    projects: rows.map((p) => ({ id: p.id, name: p.name, websiteUrl: p.websiteUrl, domain: p.domain, lastRunAt: finished.get(p.id) ?? null })),
  };
}

/**
 * Creates the project, its brand and competitors with derived aliases, in one transaction. The site's
 * home page is the first page to check, so a new project's claims have one own-site page; the user adds
 * more in settings.
 */
export function createProject(db: Db, input: CreateProjectInput, now: string): { id: string } {
  return transaction(db, (tx) => {
    const project = tx
      .insert(projects)
      .values({ name: input.name, websiteUrl: input.websiteUrl.websiteUrl, domain: input.websiteUrl.domain, createdAt: now, configChangedAt: now })
      .returning({ id: projects.id })
      .get();
    insertEntity(tx, project.id, { kind: "brand", name: input.name, domain: input.websiteUrl.domain, otherNames: [], position: 0 }, now);
    input.competitors.forEach((c, i) => {
      insertEntity(tx, project.id, { kind: "competitor", ...c, position: i + 1 }, now);
    });
    const home = normalizeUrl(input.websiteUrl.websiteUrl);
    if (home) tx.insert(evidenceUrls).values({ projectId: project.id, url: home, position: 0, createdAt: now }).run();
    return { id: project.id };
  });
}

/**
 * When the shown run's answers were asked: its creation, or for a Re-check the oldest copied answer's
 * (copies keep their original time), so a Re-check doesn't clear the stale banner.
 */
function answersAskedAt(db: Db, run: { id: string; createdAt: string }): string {
  return db.select({ at: min(answers.createdAt) }).from(answers).where(eq(answers.runId, run.id)).get()?.at ?? run.createdAt;
}

/** The header every tab renders. Null for an unknown project. */
export function getProjectHeader(db: Db, projectId: string): ProjectHeader | null {
  const project = db.select().from(projects).where(eq(projects.id, projectId)).get();
  if (!project) return null;

  const shown = latestSucceededRun(db, projectId);
  const finished = latestFinishedRun(db, projectId);
  const active = activeRun(db, projectId);
  const promptCount = db.select({ n: count() }).from(prompts).where(eq(prompts.projectId, projectId)).get()?.n ?? 0;

  let shownRun: ProjectHeader["shownRun"] = null;
  if (shown) {
    const byStatus = db.select({ status: answers.status, n: count() }).from(answers).where(eq(answers.runId, shown.id)).groupBy(answers.status).all();
    shownRun = {
      id: shown.id,
      finishedAt: shown.finishedAt,
      recordedAt: shown.recordedAt,
      succeeded: byStatus.find((r) => r.status === "succeeded")?.n ?? 0,
      total: byStatus.reduce((sum, r) => sum + r.n, 0),
      claimCount: listedClaimGroupCount(db, shown.id),
    };
  }

  const laterFailedRun =
    finished && finished.id !== shown?.id && isFailedStatus(finished.status)
      ? { id: finished.id, finishedAt: finished.finishedAt, status: finished.status, errorMessage: finished.errorMessage }
      : null;

  return {
    id: project.id,
    name: project.name,
    domain: project.domain,
    promptCount,
    shownRun,
    laterFailedRun,
    activeRunId: active?.id ?? null,
    // ISO UTC strings compare in time order. A Run now in progress will pick the changes up, so no banner
    // then; a Re-check won't (it reuses the stored answers).
    stale: shown !== undefined && active?.trigger !== "run" && project.configChangedAt > answersAskedAt(db, shown),
  };
}
