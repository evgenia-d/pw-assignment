import "server-only";
import { and, asc, count, eq, inArray, notInArray } from "drizzle-orm";
import type { StartRunRequest } from "@/contract/run";
import { ANSWER_ERROR_MESSAGES } from "@/domain/answer-errors";
import { ACTIVE_RUN_STATUSES, type RunStage, UNFINISHED_ANSWER_STATUSES } from "@/domain/runs";
import { modelsFor } from "@/server/config/models";
import { type Db, type Tx, transaction } from "@/server/db/client";
import { answers, projects, prompts, runs } from "@/server/db/schema";
import { errorDetail, log } from "@/server/log";
import type { PipelineStage, RunContext } from "./context";
import { activeRun } from "./latest";
import { clearCheckProgress } from "./progress";
import { activeRunIds, runJob } from "./registry";

export type StartFailure = {
  ok: false;
  status: 400 | 404 | 409;
  code: "not_found" | "not_configured" | "no_prompts" | "no_run" | "run_active";
  message: string;
};
export type StartRunResult = { ok: true; runId: string } | StartFailure;

/** What one kind of run (Run now, Re-check) puts in its run row and fills in, in the creating transaction. */
export interface RunPlan {
  trigger: (typeof runs.$inferInsert)["trigger"];
  modelConfig: string;
  /** Writes the run's starting rows (queued answers, or copied ones). */
  fill: (tx: Tx, runId: string) => void;
}

const NO_ANSWERS = "No provider returned an answer";
/** Shown to the client instead of the thrown error, whose text can carry SQL params (answer text). */
const RUN_FAILED = "Run failed: internal error";

/** True for the unique-index violation that means "this project already has an active run". */
function isActiveRunConflict(error: unknown): boolean {
  for (let e: unknown = error; e instanceof Error; e = e.cause) {
    if ((e as { code?: unknown }).code === "SQLITE_CONSTRAINT_UNIQUE" && e.message.includes("runs.project_id")) return true;
  }
  return false;
}

/**
 * Creates a run in one BEGIN IMMEDIATE transaction and starts its job over `stages` without awaiting it.
 * Every kind of run gets the same refusals: unknown project (404), no Anthropic key (400: the fact check
 * runs on Anthropic, so the run couldn't finish; no run row written), and a second active run (409: the
 * database's partial unique index refuses it, so two quick clicks can't both start one). `plan` adds its
 * own refusal or says what to write.
 */
export function createRun(
  ctx: RunContext,
  projectId: string,
  plan: (tx: Tx, now: string) => StartFailure | RunPlan,
  stages: readonly PipelineStage[],
): StartRunResult {
  const now = ctx.now();
  try {
    const result = transaction(ctx.db, (tx): StartRunResult => {
      if (!tx.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).get()) {
        return { ok: false, status: 404, code: "not_found", message: "Project not found." };
      }
      if (!ctx.providers.some((p) => p.provider === "anthropic")) {
        return { ok: false, status: 400, code: "not_configured", message: "Set ANTHROPIC_API_KEY in .env.local to run checks." };
      }
      // Inside BEGIN IMMEDIATE, so two starts can't both pass this check. The partial unique index (caught
      // below) is a backstop for a writer that skips it, e.g. a script.
      if (activeRun(tx, projectId)) return { ok: false, status: 409, code: "run_active", message: "A run is already in progress for this project." };
      const planned = plan(tx, now);
      if ("ok" in planned) return planned;
      const run = tx.insert(runs).values({ projectId, trigger: planned.trigger, status: "queued", modelConfig: planned.modelConfig, createdAt: now }).returning({ id: runs.id }).get();
      planned.fill(tx, run.id);
      return { ok: true, runId: run.id };
    });
    if (result.ok) launchRun(ctx, result.runId, stages);
    return result;
  } catch (error) {
    if (isActiveRunConflict(error)) {
      return { ok: false, status: 409, code: "run_active", message: "A run is already in progress for this project." };
    }
    throw error;
  }
}

/** Run now: one queued answer per prompt × configured provider, then every stage. */
export function startRun(ctx: RunContext, projectId: string, trigger: StartRunRequest["trigger"] = "run"): StartRunResult {
  const modelConfig = JSON.stringify({ tier: ctx.tier, ...modelsFor(ctx.tier), answerModels: ctx.providers.map((p) => ({ provider: p.provider, modelId: p.modelId })) });
  return createRun(
    ctx,
    projectId,
    (tx, now) => {
      const promptRows = tx.select().from(prompts).where(eq(prompts.projectId, projectId)).orderBy(asc(prompts.position)).all();
      if (promptRows.length === 0) {
        return { ok: false, status: 400, code: "no_prompts", message: "Add at least one prompt before running." };
      }
      return {
        trigger,
        modelConfig,
        fill: (fillTx, runId) => {
          for (const prompt of promptRows) {
            for (const provider of ctx.providers) {
              fillTx.insert(answers)
                .values({ runId, promptId: prompt.id, promptText: prompt.text, provider: provider.provider, modelId: provider.modelId, status: "queued", createdAt: now })
                .run();
            }
          }
        },
      };
    },
    ctx.stages,
  );
}

/** Starts a created run's job in the background over `stages`; the job's one catch marks the run failed. */
function launchRun(ctx: RunContext, runId: string, stages: readonly PipelineStage[]): void {
  const job = async () => {
    try {
      await executeRun(ctx, runId, stages);
    } finally {
      clearCheckProgress(runId);
    }
  };
  runJob(runId, job, (error) => {
    markRunFailed(ctx, runId, error);
  });
}

/** The run row, only while it still has the expected status (backend rules: conditional status changes). */
function isRun(runId: string, status: "queued" | "running") {
  return and(eq(runs.id, runId), eq(runs.status, status));
}

/**
 * Every status change is conditional and stops the job when it changes nothing: the run may have been
 * ended elsewhere (another server process's startup recovery marked it interrupted), and a run that is
 * no longer live must not start paid work or overwrite how it ended.
 */
async function executeRun(ctx: RunContext, runId: string, stages: readonly PipelineStage[]): Promise<void> {
  const started = ctx.db.update(runs).set({ status: "running", startedAt: ctx.now() }).where(isRun(runId, "queued")).run();
  if (started.changes === 0) {
    log("warn", "run.not_queued", { runId });
    return;
  }
  log("info", "run.started", { runId });

  for (const stage of stages) {
    if (!setStage(ctx.db, runId, stage.name)) {
      log("warn", "run.ended_elsewhere", { runId, stage: stage.name });
      return;
    }
    const result = await stage.run(ctx, runId);
    if (result.failRun !== null) {
      const failed = ctx.db.update(runs).set({ status: "failed", errorMessage: result.failRun, finishedAt: ctx.now() }).where(isRun(runId, "running")).run();
      log(failed.changes > 0 ? "warn" : "info", failed.changes > 0 ? "run.stage_failed_run" : "run.ended_elsewhere", { runId, stage: stage.name });
      return;
    }
  }

  const succeeded = ctx.db
    .select({ n: count() })
    .from(answers)
    .where(and(eq(answers.runId, runId), eq(answers.status, "succeeded")))
    .get()?.n ?? 0;
  // A run with no answers must not become the "latest succeeded run" that feeds metrics.
  const status = succeeded > 0 ? "succeeded" : "failed";
  const finished = ctx.db
    .update(runs)
    .set({ status, errorMessage: succeeded > 0 ? null : NO_ANSWERS, finishedAt: ctx.now() })
    .where(isRun(runId, "running"))
    .run();
  if (finished.changes === 0) {
    log("warn", "run.ended_elsewhere", { runId });
    return;
  }
  log("info", "run.finished", { runId, status, succeeded });
}

/** Moves a running run to `stage`; false when the run is no longer running. */
function setStage(db: Db, runId: string, stage: RunStage): boolean {
  return db.update(runs).set({ stage }).where(isRun(runId, "running")).run().changes > 0;
}

/**
 * The job's one catch: a run still active and its unfinished cells end failed, never left running.
 * A run already ended elsewhere (interrupted) keeps its status. The rows get a fixed message; the
 * detail goes to the log only.
 */
function markRunFailed(ctx: RunContext, runId: string, error: unknown): void {
  const now = ctx.now();
  log("error", "run.failed", { runId, detail: errorDetail(error) });
  transaction(ctx.db, (tx) => {
    const failed = tx
      .update(runs)
      .set({ status: "failed", errorMessage: RUN_FAILED, finishedAt: now })
      .where(and(eq(runs.id, runId), inArray(runs.status, [...ACTIVE_RUN_STATUSES])))
      .run();
    if (failed.changes === 0) return;
    tx.update(answers)
      .set({ status: "failed", errorType: "run_failed", errorMessage: ANSWER_ERROR_MESSAGES.run_failed, finishedAt: now })
      .where(and(eq(answers.runId, runId), inArray(answers.status, [...UNFINISHED_ANSWER_STATUSES])))
      .run();
  });
}

/**
 * On server start, runs still queued/running were cut off by a restart (runs with a job in this
 * process are skipped, in case dev hot reload calls this again while one is live):
 * they and their unfinished answers become `interrupted`, which also frees the one-active-run lock.
 */
export function interruptUnfinishedRuns(db: Db, now: string): number {
  return transaction(db, (tx) => {
    const live = activeRunIds();
    const stuck = tx
      .select({ id: runs.id })
      .from(runs)
      .where(and(inArray(runs.status, [...ACTIVE_RUN_STATUSES]), live.length > 0 ? notInArray(runs.id, live) : undefined))
      .all()
      .map((r) => r.id);
    if (stuck.length === 0) return 0;
    tx.update(answers)
      .set({ status: "interrupted", errorType: "interrupted", errorMessage: ANSWER_ERROR_MESSAGES.interrupted, finishedAt: now })
      .where(and(inArray(answers.runId, stuck), inArray(answers.status, [...UNFINISHED_ANSWER_STATUSES])))
      .run();
    tx.update(runs).set({ status: "interrupted", errorMessage: "Interrupted by a server restart", finishedAt: now }).where(inArray(runs.id, stuck)).run();
    return stuck.length;
  });
}
