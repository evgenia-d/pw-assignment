import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { PromptCell, PromptsResponse } from "@/contract/prompts";
import { brandMentioned, mentionsEntity } from "@/domain/mentions";
import { conflictingPerAnswer } from "@/domain/problem-cells";
import { PROVIDERS, type Provider } from "@/domain/runs";
import { checkGroups } from "@/server/read/claims";
import type { Db } from "@/server/db/client";
import { answers, claimGroups, claims, mentions, projects, prompts } from "@/server/db/schema";
import { loadEntities } from "@/server/projects/entities";
import { latestSucceededRun } from "@/server/runs/latest";
import { answerModels } from "@/server/runs/answer-models";

/** Conflicting claim mentions per answer, from each group's read-time status (verified quotes, not the stored outcome). */
function conflictingByAnswer(db: Db, runId: string, answerIds: readonly string[]): Map<string, number> {
  const groups = db.select({ id: claimGroups.id, checkStatus: claimGroups.checkStatus, outcome: claimGroups.outcome }).from(claimGroups).where(eq(claimGroups.runId, runId)).all();
  if (groups.length === 0 || answerIds.length === 0) return new Map();
  const checked = checkGroups(db, groups);
  const pairs = db.selectDistinct({ answerId: claims.answerId, groupId: claims.groupId }).from(claims).where(inArray(claims.answerId, [...answerIds])).all();
  return conflictingPerAnswer(pairs, (groupId) => checked.get(groupId)?.verdicts.status);
}

/**
 * The Prompts tab: every prompt (current text, prompt order) with its answers in the latest succeeded run
 * as cells. A prompt added after the run has no cells ("Not run yet"). `configured` are the providers
 * with a key; the others get the "isn't set up" line. Null for an unknown project.
 */
export function getPromptTable(db: Db, projectId: string, configured: readonly Provider[]): PromptsResponse | null {
  const project = db.select({ domain: projects.domain }).from(projects).where(eq(projects.id, projectId)).get();
  if (!project) return null;
  const brand = loadEntities(db, projectId).find((e) => e.kind === "brand");
  if (!brand) throw new Error(`project ${projectId} has no brand entity`);

  const promptRows = db.select({ id: prompts.id, text: prompts.text, position: prompts.position }).from(prompts).where(eq(prompts.projectId, projectId)).orderBy(asc(prompts.position)).all();
  const run = latestSucceededRun(db, projectId);
  const answerRows = run
    ? db
        .select({ id: answers.id, promptId: answers.promptId, provider: answers.provider, modelId: answers.modelId, status: answers.status, errorType: answers.errorType })
        .from(answers)
        .where(eq(answers.runId, run.id))
        .all()
    : [];
  const answerIds = answerRows.map((a) => a.id);
  // No row = unknown (the brand's names changed since the run, so its counts were cleared).
  const brandMentions = new Map(
    answerIds.length === 0
      ? []
      : db
          .select({ answerId: mentions.answerId, count: mentions.count })
          .from(mentions)
          .where(and(inArray(mentions.answerId, answerIds), eq(mentions.entityId, brand.id)))
          .all()
          .map((m) => [m.answerId, m.count] as const),
  );
  const conflicting = run ? conflictingByAnswer(db, run.id, answerIds) : new Map<string, number>();

  const cellsByPrompt = new Map<string, PromptCell[]>();
  for (const a of answerRows) {
    const count = brandMentions.get(a.id);
    const cell: PromptCell = {
      provider: a.provider,
      answerId: a.id,
      status: a.status,
      errorType: a.errorType,
      mentionsBrand: brandMentioned(count),
      conflicting: conflicting.get(a.id) ?? 0,
    };
    cellsByPrompt.set(a.promptId, [...(cellsByPrompt.get(a.promptId) ?? []), cell]);
  }

  const providers = answerModels(answerRows);
  return {
    run: run ? { id: run.id, createdAt: run.createdAt, finishedAt: run.finishedAt } : null,
    brand: { name: brand.name, domain: project.domain },
    providers,
    // "…isn't set up, so it was skipped" explains a missing column; a provider the shown run has (e.g. the
    // recorded run on an install without keys) isn't missing.
    notConfigured: PROVIDERS.filter((p) => !configured.includes(p) && !providers.some((c) => c.provider === p)),
    prompts: promptRows.map((p) => ({
      ...p,
      namesBrand: mentionsEntity(p.text, brand.aliases),
      cells: (cellsByPrompt.get(p.id) ?? []).sort((a, b) => PROVIDERS.indexOf(a.provider) - PROVIDERS.indexOf(b.provider)),
    })),
  };
}
