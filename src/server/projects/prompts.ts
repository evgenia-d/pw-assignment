import "server-only";
import { and, count, countDistinct, eq, inArray, isNotNull, max, ne, notExists } from "drizzle-orm";
import type { PromptCounts, PromptImpact, PromptView } from "@/contract/prompts";
import { citedByCounts } from "@/domain/evidence";
import { type Db, type Tx, transaction } from "@/server/db/client";
import { answers, citations, claimGroups, claims, groupSources, projects, prompts, snapshots } from "@/server/db/schema";
import { refuseWhileRunning } from "@/server/runs/latest";
import { markConfigChanged } from "./entities";

type Failure<S extends number, C extends string> = { ok: false; status: S; code: C; message: string };
const notFound = { ok: false, status: 404, code: "not_found", message: "Prompt not found." } as const;
const duplicate = { ok: false, status: 409, code: "duplicate_prompt", message: "This prompt is already in the project." } as const;

export type PromptWriteResult = { ok: true; prompt: PromptView } | Failure<404, "not_found"> | Failure<409, "duplicate_prompt">;
export type DeletePromptResult = { ok: true; deleted: PromptCounts } | Failure<404, "not_found"> | Failure<409, "run_active">;

const promptColumns = { id: prompts.id, text: prompts.text, position: prompts.position };

/** Exact text after trimming: unique per project (the database's unique index says the same). */
function takenBy(tx: Tx, projectId: string, text: string, exceptId?: string): boolean {
  const where = and(eq(prompts.projectId, projectId), eq(prompts.text, text), exceptId ? ne(prompts.id, exceptId) : undefined);
  return tx.select({ id: prompts.id }).from(prompts).where(where).get() !== undefined;
}

/**
 * Answers and claim mentions (distinct answer × group) the prompt has across all runs: what a delete
 * cascades; `runs` is how many runs those answers come from (the table shows only one run).
 */
function impactOf(db: Db | Tx, promptId: string): PromptCounts & Pick<PromptImpact, "runs"> {
  const totals = db.select({ answers: count(), runs: countDistinct(answers.runId) }).from(answers).where(eq(answers.promptId, promptId)).get();
  const pairs = db
    .selectDistinct({ answerId: claims.answerId, groupId: claims.groupId })
    .from(claims)
    .innerJoin(answers, eq(answers.id, claims.answerId))
    .where(and(eq(answers.promptId, promptId), isNotNull(claims.groupId)))
    .all();
  return { answers: totals?.answers ?? 0, claimMentions: pairs.length, runs: totals?.runs ?? 0 };
}

/** A new prompt at the end of the list. Raises the stale banner. 409 for text already in the project. */
export function addPrompt(db: Db, projectId: string, text: string, now: string): PromptWriteResult {
  return transaction(db, (tx): PromptWriteResult => {
    if (!tx.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).get()) return { ...notFound, message: "Project not found." };
    if (takenBy(tx, projectId, text)) return duplicate;
    const last = tx.select({ position: max(prompts.position) }).from(prompts).where(eq(prompts.projectId, projectId)).get()?.position;
    const prompt = tx
      .insert(prompts)
      .values({ projectId, text, position: last == null ? 0 : last + 1, createdAt: now, updatedAt: now })
      .returning(promptColumns)
      .get();
    markConfigChanged(tx, projectId, now);
    return { ok: true, prompt };
  });
}

/**
 * Edits the text in place; past answers keep the prompt as asked (their own snapshot). Unchanged text is
 * a no-op (no stale banner). 409 for the text of another prompt.
 */
export function editPrompt(db: Db, promptId: string, text: string, now: string): PromptWriteResult {
  return transaction(db, (tx): PromptWriteResult => {
    const current = tx.select({ ...promptColumns, projectId: prompts.projectId }).from(prompts).where(eq(prompts.id, promptId)).get();
    if (!current) return notFound;
    const { projectId, ...view } = current;
    if (current.text === text) return { ok: true, prompt: view };
    if (takenBy(tx, projectId, text, promptId)) return duplicate;
    tx.update(prompts).set({ text, updatedAt: now }).where(eq(prompts.id, promptId)).run();
    markConfigChanged(tx, projectId, now);
    return { ok: true, prompt: { ...view, text } };
  });
}

/** The prompt and what deleting it would remove (the confirm dialog's counts). */
export function getPromptImpact(db: Db, promptId: string): PromptImpact | null {
  const prompt = db.select({ ...promptColumns, projectId: prompts.projectId }).from(prompts).where(eq(prompts.id, promptId)).get();
  return prompt ? { ...prompt, ...impactOf(db, promptId) } : null;
}

/**
 * Deletes the prompt; the database cascades its answers, their citations, mentions and claims. Claim
 * groups left with no claims are deleted too (their checked pages and quotes cascade), so no screen
 * shows a group nobody stated; surviving groups get their pages' "cited by" counts recounted. Refused (409) while a run is active: the job would write rows for a
 * prompt that just vanished. One transaction.
 */
export function deletePrompt(db: Db, promptId: string, now: string): DeletePromptResult {
  return transaction(db, (tx): DeletePromptResult => {
    const prompt = tx.select({ projectId: prompts.projectId }).from(prompts).where(eq(prompts.id, promptId)).get();
    if (!prompt) return notFound;
    const running = refuseWhileRunning(tx, prompt.projectId, "Delete the prompt");
    if (running) return running;

    const impact = impactOf(tx, promptId);
    const deleted = { answers: impact.answers, claimMentions: impact.claimMentions };
    const touchedGroups = tx
      .selectDistinct({ id: claims.groupId })
      .from(claims)
      .innerJoin(answers, eq(answers.id, claims.answerId))
      .where(and(eq(answers.promptId, promptId), isNotNull(claims.groupId)))
      .all()
      .flatMap((r) => (r.id ? [r.id] : []));

    tx.delete(prompts).where(eq(prompts.id, promptId)).run();
    if (touchedGroups.length > 0) {
      tx.delete(claimGroups)
        .where(and(inArray(claimGroups.id, touchedGroups), notExists(tx.select({ id: claims.id }).from(claims).where(eq(claims.groupId, claimGroups.id)))))
        .run();
      // Surviving groups: "cited by N answers" counted again over the answers they still have, by the
      // evidence stage's rule (`citedByCounts`).
      const sources = tx
        .select({ id: groupSources.id, groupId: groupSources.groupId, tier: groupSources.tier, normalizedUrl: snapshots.normalizedUrl })
        .from(groupSources)
        .innerJoin(snapshots, eq(snapshots.id, groupSources.snapshotId))
        .where(inArray(groupSources.groupId, touchedGroups))
        .orderBy(groupSources.groupId, groupSources.position)
        .all();
      const cited = tx
        .selectDistinct({ groupId: claims.groupId, answerId: citations.answerId, normalizedUrl: citations.normalizedUrl })
        .from(claims)
        .innerJoin(citations, eq(citations.answerId, claims.answerId))
        .where(inArray(claims.groupId, touchedGroups))
        .all();
      for (const groupId of new Set(sources.map((s) => s.groupId))) {
        const own = sources.filter((s) => s.groupId === groupId);
        const counts = citedByCounts(cited.filter((c) => c.groupId === groupId), own);
        own.forEach((s, i) => tx.update(groupSources).set({ citedByCount: counts[i] ?? 0 }).where(eq(groupSources.id, s.id)).run());
      }
    }
    markConfigChanged(tx, prompt.projectId, now);
    return { ok: true, deleted };
  });
}
