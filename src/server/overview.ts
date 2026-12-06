import "server-only";
import { asc, eq, inArray } from "drizzle-orm";
import type { OverviewResponse } from "@/contract/overview";
import { entitiesNamedIn } from "@/domain/mentions";
import { PROVIDERS } from "@/domain/runs";
import { type VisibilityAnswer, type VisibilityMode, type VisibilitySet, visibility } from "@/domain/visibility";
import type { Db } from "@/server/db/client";
import { answers, mentions, projects } from "@/server/db/schema";
import { loadEntities } from "@/server/projects/entities";
import { latestSucceededRun } from "@/server/runs/latest";

/**
 * Overview for the latest succeeded run: visibility for both toggle positions, computed from stored
 * mention rows. Whether a prompt names an entity is matched on the prompt as asked (the answer's
 * snapshot), with the entity's current aliases. Null for an unknown project.
 */
export function getOverview(db: Db, projectId: string): OverviewResponse | null {
  if (!db.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).get()) return null;
  const run = latestSucceededRun(db, projectId);
  if (!run) return { run: null, visibility: null };

  const entityList = loadEntities(db, projectId);
  const brand = entityList.find((e) => e.kind === "brand");
  if (!brand) throw new Error(`project ${projectId} has no brand entity`);

  const answerRows = db
    .select({ id: answers.id, promptId: answers.promptId, promptText: answers.promptText, provider: answers.provider, modelId: answers.modelId, status: answers.status })
    .from(answers)
    .where(eq(answers.runId, run.id))
    .orderBy(asc(answers.createdAt))
    .all();
  const mentionRows =
    answerRows.length === 0
      ? []
      : db
          .select({ answerId: mentions.answerId, entityId: mentions.entityId, count: mentions.count })
          .from(mentions)
          .where(inArray(mentions.answerId, answerRows.map((a) => a.id)))
          .all();

  const countsByAnswer = new Map<string, Map<string, number>>();
  for (const m of mentionRows) {
    const counts = countsByAnswer.get(m.answerId) ?? new Map<string, number>();
    counts.set(m.entityId, m.count);
    countsByAnswer.set(m.answerId, counts);
  }

  // Matching is per distinct prompt text, not per answer (each prompt has one answer per model).
  const namesCache = new Map<string, Set<string>>();
  const promptNames = (text: string): Set<string> => {
    let names = namesCache.get(text);
    if (!names) {
      names = entitiesNamedIn(text, entityList);
      namesCache.set(text, names);
    }
    return names;
  };

  const input: VisibilityAnswer[] = answerRows.map((a) => ({
    provider: a.provider,
    succeeded: a.status === "succeeded",
    mentionCounts: countsByAnswer.get(a.id) ?? new Map<string, number>(),
    promptNames: promptNames(a.promptText),
  }));

  // Columns: the models that were asked in this run (a provider without a key has no answers, so no column).
  const providers = PROVIDERS.flatMap((provider) => {
    const row = answerRows.find((a) => a.provider === provider);
    return row ? [{ provider, modelId: row.modelId }] : [];
  });

  const prompts = new Map(answerRows.map((a) => [a.promptId, a.promptText]));
  const named = [...prompts.values()].filter((text) => promptNames(text).has(brand.id)).length;

  const visibilityInput = { brandId: brand.id, entityIds: entityList.map((e) => e.id), providers: providers.map((p) => p.provider), answers: input };
  const sets = {
    all: visibility(visibilityInput, "all"),
    unprompted: visibility(visibilityInput, "unprompted"),
  } satisfies Record<VisibilityMode, VisibilitySet>;

  return {
    run: { id: run.id, createdAt: run.createdAt, finishedAt: run.finishedAt },
    visibility: {
      brandId: brand.id,
      entities: entityList.map((e) => ({ id: e.id, name: e.name, kind: e.kind })),
      providers,
      promptsNamingBrand: { named, total: prompts.size },
      sets,
    },
  };
}
