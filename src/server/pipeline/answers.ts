import "server-only";
import { and, eq } from "drizzle-orm";
import { ANSWER_ERROR_MESSAGES, answerWarning } from "@/domain/answer-errors";
import { toPlainText } from "@/domain/plain-text";
import { classifySource, dedupeCitations } from "@/domain/url";
import { eachLimited } from "@/server/concurrency";
import { transaction } from "@/server/db/client";
import { answers, citations, prompts, runs } from "@/server/db/schema";
import { callRecorded } from "@/server/llm/recorded-call";
import { errorDetail, log } from "@/server/log";
import { sourceDomainsOf } from "@/server/projects/entities";
import type { AnswerProvider } from "@/server/providers";
import { UNREADABLE_BODY } from "@/server/providers/shared";
import { NEXT_STAGE, type PipelineStage, type RunContext } from "@/server/runs/context";

/** SPEC: ~3 concurrent calls per provider. */
const CONCURRENCY_PER_PROVIDER = 3;

type AnswerRow = typeof answers.$inferSelect;

function sourceDomains(ctx: RunContext, runId: string): ReturnType<typeof sourceDomainsOf> {
  const run = ctx.db.select({ projectId: runs.projectId }).from(runs).where(eq(runs.id, runId)).get();
  if (!run) throw new Error(`run ${runId} not found`);
  return sourceDomainsOf(ctx.db, run.projectId);
}

/** The cell, only while it still has the expected status, so a late result never overwrites a finished cell. */
function isCell(id: string, status: "queued" | "running") {
  return and(eq(answers.id, id), eq(answers.status, status));
}

/**
 * Never throws: an error on our side (storing the result, writing usage) fails this cell only, so the
 * other cells keep going and the run isn't failed while calls are still in flight.
 */
async function answerCell(ctx: RunContext, provider: AnswerProvider, row: AnswerRow, domains: ReturnType<typeof sourceDomainsOf>): Promise<void> {
  try {
    await answerOne(ctx, provider, row, domains);
  } catch (error) {
    // The row gets a fixed message: a db error's own text can carry the SQL params (answer text).
    log("error", "answer.store_failed", { runId: row.runId, answerId: row.id, detail: errorDetail(error) });
    try {
      ctx.db
        .update(answers)
        .set({ status: "failed", errorType: "store_failed", errorMessage: ANSWER_ERROR_MESSAGES.store_failed, finishedAt: ctx.now() })
        .where(isCell(row.id, "running"))
        .run();
    } catch (writeError) {
      log("error", "answer.mark_failed_failed", { answerId: row.id, detail: errorDetail(writeError) });
    }
  }
}

async function answerOne(ctx: RunContext, provider: AnswerProvider, row: AnswerRow, domains: ReturnType<typeof sourceDomainsOf>): Promise<void> {
  // Claim the cell first: one that is no longer queued (failed by the run's catch, interrupted) must not
  // cost a provider call whose result would be dropped anyway.
  const claimed = ctx.db.update(answers).set({ status: "running", startedAt: ctx.now() }).where(isCell(row.id, "queued")).run();
  if (claimed.changes === 0) return;

  const target = { runId: row.runId, answerId: row.id, step: "answer" as const, provider: provider.provider, modelId: provider.modelId };
  const result = await callRecorded(ctx, target, {
    attempt: async (signal) => {
      const value = await provider.ask(row.promptText, signal);
      return { value, usage: value.usage };
    },
    timeoutMs: ctx.answerTimeoutMs,
  });

  const finishedAt = ctx.now();
  const costTotal = result.costMicros;

  if (!result.ok) {
    // The provider's own text stays in the log: it can echo request details (a masked key).
    log("warn", "answer.failed", { runId: row.runId, answerId: row.id, provider: provider.provider, kind: result.kind, detail: result.message });
    ctx.db
      .update(answers)
      .set({ status: "failed", errorType: result.kind, errorMessage: ANSWER_ERROR_MESSAGES[result.kind], retries: result.retries, latencyMs: result.latencyMs, costMicros: costTotal, finishedAt })
      .where(isCell(row.id, "running"))
      .run();
    return;
  }

  const a = result.value;
  const unreadable = a.searchError === UNREADABLE_BODY;
  if (a.searchError !== null) log("warn", "answer.search_error", { runId: row.runId, answerId: row.id, provider: provider.provider, detail: a.searchError });
  const warning = answerWarning({ unreadable, truncated: a.truncated, searchFailed: a.searchError !== null });
  // One row per page however it was linked; non-http(s) URLs are dropped (never rendered as links).
  const cited = dedupeCitations(a.citations);

  transaction(ctx.db, (tx) => {
    const updated = tx
      .update(answers)
      .set({
        status: "succeeded",
        text: a.text,
        plainText: toPlainText(a.text),
        // A succeeded answer can still carry a warning: unreadable body, cut off, or the search tool failed.
        errorType: warning.errorType,
        errorMessage: warning.errorMessage,
        retries: result.retries,
        latencyMs: result.latencyMs,
        inputTokens: a.usage.inputTokens,
        outputTokens: a.usage.outputTokens,
        searches: a.usage.searches,
        costMicros: costTotal,
        rawResponse: JSON.stringify(a.raw ?? null),
        finishedAt,
      })
      .where(isCell(row.id, "running"))
      .run();
    // Finished elsewhere meanwhile (the run's catch failed it): leave it as it is.
    if (updated.changes === 0) return;
    cited.forEach((c, position) => {
      tx.insert(citations)
        .values({
          answerId: row.id,
          url: c.url,
          normalizedUrl: c.normalizedUrl,
          title: c.title,
          snippet: c.snippet,
          sourceType: classifySource(c.normalizedUrl, domains),
          position,
        })
        .run();
    });
  });
}

/**
 * Stage 1: ask every queued prompt × provider cell. Providers run side by side, each with at most 3
 * calls in flight; a failed cell is stored as failed and never stops the others.
 */
export const answersStage: PipelineStage = {
  name: "answers",
  async run(ctx, runId) {
    const domains = sourceDomains(ctx, runId);
    const queued = ctx.db
      .select({ answer: answers })
      .from(answers)
      .innerJoin(prompts, eq(prompts.id, answers.promptId))
      .where(and(eq(answers.runId, runId), eq(answers.status, "queued")))
      // Every cell shares the run's createdAt, so order by the prompt list to fill the grid top-down.
      .orderBy(prompts.position)
      .all()
      .map((r) => r.answer);

    await Promise.all(
      ctx.providers.map((provider) =>
        eachLimited(
          queued.filter((row) => row.provider === provider.provider),
          CONCURRENCY_PER_PROVIDER,
          (row) => answerCell(ctx, provider, row, domains),
        ),
      ),
    );
    return NEXT_STAGE;
  },
};
