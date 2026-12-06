import "server-only";
import { asc, eq, inArray } from "drizzle-orm";
import type { OverviewResponse } from "@/contract/overview";
import { costByStage } from "@/domain/cost";
import { entitiesNamedIn } from "@/domain/mentions";
import { accuracy } from "@/domain/score";
import { type VisibilityAnswer, type VisibilityMode, type VisibilitySet, visibility } from "@/domain/visibility";
import { worthALook } from "@/domain/worth-a-look";
import { checkGroups } from "@/server/claims";
import type { Db } from "@/server/db/client";
import { answers, claimGroups, claims, mentions, projects, usage } from "@/server/db/schema";
import { loadEntities } from "@/server/projects/entities";
import { latestSucceededRun } from "@/server/runs/latest";
import { answerModels } from "@/server/runs/models";
import type { Provider } from "@/domain/runs";

type RunRow = NonNullable<ReturnType<typeof latestSucceededRun>>;
type AnswerRow = { id: string; promptId: string; provider: Provider; modelId: string };

/**
 * The Accuracy card: score overall and per model, "Worth a look" counts and the run's cost by stage.
 * Group outcomes come from `checkGroups` (quotes re-verified against the stored page text), the same
 * path as Claims and Prompts, so the three tabs can't disagree. A claim mention is a distinct
 * (answer, group) pair; claims not grouped yet are left out.
 */
function accuracyOf(db: Db, run: RunRow, answerRows: readonly AnswerRow[], providers: readonly { provider: Provider; modelId: string }[]): NonNullable<OverviewResponse["accuracy"]> {
  const groupRows = db.select({ id: claimGroups.id, checkStatus: claimGroups.checkStatus, outcome: claimGroups.outcome }).from(claimGroups).where(eq(claimGroups.runId, run.id)).all();
  const checked = checkGroups(db, groupRows);
  const answerById = new Map(answerRows.map((a) => [a.id, a]));
  const pairs =
    answerRows.length === 0
      ? []
      : db
          .selectDistinct({ answerId: claims.answerId, groupId: claims.groupId })
          .from(claims)
          .where(inArray(claims.answerId, answerRows.map((a) => a.id)))
          .all();

  const scored = pairs.flatMap((p) => {
    const answer = answerById.get(p.answerId);
    const verdicts = p.groupId === null ? undefined : checked.get(p.groupId)?.verdicts;
    if (!answer || p.groupId === null || !verdicts) return [];
    return [{ answerId: answer.id, promptId: answer.promptId, groupId: p.groupId, provider: answer.provider, outcome: verdicts.status === "check_failed" ? null : verdicts.status }];
  });
  const report = accuracy(scored, providers.map((p) => p.provider));

  const look = worthALook(
    [...checked].map(([id, { verdicts }]) => ({ id, status: verdicts.status, decidingTier: verdicts.decidingTier, needsUpdate: verdicts.needsUpdate })),
    scored,
  );

  // Cost counts every group the judge was asked about, including ones whose claims were since deleted:
  // the money was spent either way.
  const groupsChecked = groupRows.filter((g) => g.checkStatus === "checked").length;
  const usageRows = db.select({ step: usage.step, costMicros: usage.costMicros }).from(usage).where(eq(usage.runId, run.id)).all();

  return {
    overall: report.overall,
    // accuracy() returns one entry per provider passed in, in that order.
    byProvider: providers.map((p, i) => {
      const entry = report.byProvider[i];
      if (entry?.provider !== p.provider) throw new Error("accuracy byProvider out of order");
      return { ...p, accuracy: entry.accuracy };
    }),
    worthALook: look,
    cost: { ...costByStage(usageRows, groupsChecked), answersReused: run.trigger === "recheck", groupsChecked },
  };
}

/**
 * Overview for the latest succeeded run: visibility for both toggle positions, computed from stored
 * mention rows. Whether a prompt names an entity is matched on the prompt as asked (the answer's
 * snapshot), with the entity's current aliases. Null for an unknown project.
 */
export function getOverview(db: Db, projectId: string): OverviewResponse | null {
  const project = db.select({ domain: projects.domain }).from(projects).where(eq(projects.id, projectId)).get();
  if (!project) return null;
  const entityList = loadEntities(db, projectId);
  const brand = entityList.find((e) => e.kind === "brand");
  if (!brand) throw new Error(`project ${projectId} has no brand entity`);
  const brandView = { name: brand.name, domain: project.domain };

  const run = latestSucceededRun(db, projectId);
  if (!run) return { brand: brandView, run: null, visibility: null, accuracy: null };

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
  const providers = answerModels(answerRows);

  const prompts = new Map(answerRows.map((a) => [a.promptId, a.promptText]));
  const named = [...prompts.values()].filter((text) => promptNames(text).has(brand.id)).length;

  const visibilityInput = { brandId: brand.id, entityIds: entityList.map((e) => e.id), providers: providers.map((p) => p.provider), answers: input };
  const sets = {
    all: visibility(visibilityInput, "all"),
    unprompted: visibility(visibilityInput, "unprompted"),
  } satisfies Record<VisibilityMode, VisibilitySet>;

  return {
    brand: brandView,
    run: { id: run.id, createdAt: run.createdAt, finishedAt: run.finishedAt },
    visibility: {
      brandId: brand.id,
      entities: entityList.map((e) => ({ id: e.id, name: e.name, kind: e.kind })),
      providers,
      promptsNamingBrand: { named, total: prompts.size },
      sets,
    },
    accuracy: accuracyOf(db, run, answerRows, providers),
  };
}
