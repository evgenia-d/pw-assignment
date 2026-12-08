import "server-only";
import { copiedErrorMessage } from "@/domain/answer-errors";
import { and, asc, eq, inArray, notInArray } from "drizzle-orm";
import { RECHECK_SKIPPED_STAGES, type RunStage, UNFINISHED_ANSWER_STATUSES } from "@/domain/runs";
import { classifySource } from "@/domain/url";
import { modelsFor } from "@/server/config/models";
import type { Tx } from "@/server/db/client";
import { answers, citations } from "@/server/db/schema";
import { sourceDomainsOf } from "@/server/projects/entities";
import type { RunContext } from "./context";
import { latestSucceededRun } from "./latest";
import { type StartRunResult, createRun } from "./runner";

const skipped: readonly RunStage[] = RECHECK_SKIPPED_STAGES;

/** A succeeded run's answers are all finished; the filter only guards against a row left behind. */
const finished = (runId: string) => and(eq(answers.runId, runId), notInArray(answers.status, [...UNFINISHED_ANSWER_STATUSES]));

/**
 * Copies one run's answers into another, each with its citations (tagged with the current domains) and a pointer to the
 * answer it copies. Failed and interrupted answers come along as they are, so their cells still say Failed
 * (nothing was re-asked); the stages after them only read succeeded answers. Fields are listed one by one, so a new answer column has to be
 * decided here. `extractError` isn't copied: extraction runs again. Usage columns come along: they describe that answer, and the run's
 * own cost comes from its usage rows (a Re-check makes no answer calls, so its answer cost is 0).
 */
function copyAnswers(tx: Tx, projectId: string, fromRunId: string, toRunId: string): void {
  const source = tx
    .select()
    .from(answers)
    .where(finished(fromRunId))
    .orderBy(asc(answers.createdAt))
    .all();
  if (source.length === 0) return;
  const ids = source.map((a) => a.id);
  const citationRows = tx.select().from(citations).where(inArray(citations.answerId, ids)).all();
  // Tagged again with today's domains: a site added as a competitor since is no longer third-party evidence.
  const domains = sourceDomainsOf(tx, projectId);

  for (const a of source) {
    const copy = tx
      .insert(answers)
      .values({
        runId: toRunId,
        promptId: a.promptId,
        promptText: a.promptText,
        provider: a.provider,
        modelId: a.modelId,
        status: a.status,
        text: a.text,
        plainText: a.plainText,
        errorType: a.errorType,
        errorMessage: copiedErrorMessage(a.errorType, a.errorMessage),
        retries: a.retries,
        latencyMs: a.latencyMs,
        inputTokens: a.inputTokens,
        outputTokens: a.outputTokens,
        searches: a.searches,
        costMicros: a.costMicros,
        rawResponse: a.rawResponse,
        copiedFromAnswerId: a.id,
        // When the question was asked: the stale banner compares settings changes against it.
        createdAt: a.createdAt,
        startedAt: a.startedAt,
        finishedAt: a.finishedAt,
      })
      .returning({ id: answers.id })
      .get();
    for (const c of citationRows) {
      if (c.answerId === a.id) {
        tx.insert(citations).values({ answerId: copy.id, url: c.url, normalizedUrl: c.normalizedUrl, title: c.title, snippet: c.snippet, sourceType: classifySource(c.normalizedUrl, domains), position: c.position }).run();
      }
    }
  }
}

/**
 * Re-check claims (SPEC +A2, D2): a run with trigger "recheck" that copies the latest succeeded run's
 * answers (with citations) in one BEGIN IMMEDIATE transaction, then runs stages 2→7 on them
 * (mentions are recounted with the current names). It never calls the answer providers. Same one-active-run lock as Run now (→ 409).
 */
export function startRecheck(ctx: RunContext, projectId: string): StartRunResult {
  return createRun(
    ctx,
    projectId,
    (tx) => {
      const source = latestSucceededRun(tx, projectId);
      if (!source) {
        return { ok: false, status: 400, code: "no_run", message: "Run your prompts before re-checking claims." };
      }
      // The answers come from the source run, so its answer models are recorded, not this tier's (failed
      // ones too: like Run now, a provider that failed everywhere keeps its column).
      const { extract, group, judge } = modelsFor(ctx.tier);
      const answerModels = tx
        .selectDistinct({ provider: answers.provider, modelId: answers.modelId })
        .from(answers)
        .where(finished(source.id))
        .orderBy(asc(answers.provider))
        .all();
      return {
        trigger: "recheck",
        modelConfig: JSON.stringify({ tier: ctx.tier, extract, group, judge, answerModels, recheckOf: source.id }),
        fill: (fillTx, runId) => {
          copyAnswers(fillTx, projectId, source.id, runId);
        },
      };
    },
    ctx.stages.filter((s) => !skipped.includes(s.name)),
  );
}
