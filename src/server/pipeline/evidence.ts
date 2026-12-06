import "server-only";
import { asc, eq } from "drizzle-orm";
import { type CitedPage, type EvidencePlanInput, type PageSnapshot, type PlannedPage, planEvidence, snapshotFromPage } from "@/domain/evidence";
import { transaction } from "@/server/db/client";
import { answers, citations, claimGroups, claims, evidenceUrls, groupSources, prompts, runs, snapshots } from "@/server/db/schema";
import { eachLimited } from "@/server/concurrency";
import { log } from "@/server/log";
import { NEXT_STAGE, type PipelineStage, type RunContext } from "@/server/runs/context";
import { isRunLive } from "@/server/runs/live";

/** Pages fetched at once. Most are on one site (the brand's), so this stays polite. */
const FETCH_CONCURRENCY = 4;

function loadPlanInput(ctx: RunContext, runId: string): EvidencePlanInput {
  const run = ctx.db.select({ projectId: runs.projectId }).from(runs).where(eq(runs.id, runId)).get();
  if (!run) return { ownUrls: [], groups: [] };
  const ownUrls = ctx.db
    .select({ url: evidenceUrls.url })
    .from(evidenceUrls)
    .where(eq(evidenceUrls.projectId, run.projectId))
    .orderBy(asc(evidenceUrls.position))
    .all()
    .map((r) => r.url);
  const groupIds = ctx.db
    .select({ id: claimGroups.id })
    .from(claimGroups)
    .where(eq(claimGroups.runId, runId))
    .orderBy(asc(claimGroups.position))
    .all()
    .map((g) => g.id);

  // Citations of every answer behind each group, in answer order (prompt, provider) then citation order.
  // A group with two claims from one answer lists that answer's citations twice; planEvidence counts
  // distinct answers, so that's harmless.
  const rows = ctx.db
    .select({
      groupId: claims.groupId,
      answerId: answers.id,
      url: citations.url,
      normalizedUrl: citations.normalizedUrl,
      sourceType: citations.sourceType,
    })
    .from(claims)
    .innerJoin(answers, eq(answers.id, claims.answerId))
    .innerJoin(prompts, eq(prompts.id, answers.promptId))
    .innerJoin(citations, eq(citations.answerId, answers.id))
    .where(eq(answers.runId, runId))
    .orderBy(asc(prompts.position), asc(answers.provider), asc(claims.position), asc(citations.position))
    .all();
  const byGroup = new Map<string, CitedPage[]>(groupIds.map((id) => [id, []]));
  for (const r of rows) if (r.groupId !== null) byGroup.get(r.groupId)?.push(r);
  return { ownUrls, groups: groupIds.map((groupId) => ({ groupId, citations: byGroup.get(groupId) ?? [] })) };
}

/**
 * Stage 5 (SPEC "Evidence pages"): picks the pages to check per claim group (every own page, plus ≤3
 * third-party pages cited by the group's answers), fetches each page once through the guarded fetcher,
 * and stores its normalized text with the fetch time. A page that can't be used is stored unavailable
 * with its reason; nothing here fails the run. One transaction replaces the run's snapshots and group
 * sources (verdicts are filled by the judge).
 */
export const evidenceStage: PipelineStage = {
  name: "evidence",
  async run(ctx, runId) {
    if (!isRunLive(ctx.db, runId)) return NEXT_STAGE;
    const plan = planEvidence(loadPlanInput(ctx, runId));
    const fetcher = ctx.openPageFetcher();
    const fetched = new Map<string, PageSnapshot>();

    await eachLimited(plan.pages, FETCH_CONCURRENCY, async (page: PlannedPage) => {
      // A run ended elsewhere (restart recovery, its catch) gets no more outbound requests.
      if (!isRunLive(ctx.db, runId)) return;
      const snapshot = snapshotFromPage(await fetcher.fetch(page.url), ctx.now());
      fetched.set(page.normalizedUrl, snapshot);
      log("info", "evidence.page", {
        runId,
        url: page.normalizedUrl,
        status: snapshot.status,
        reason: snapshot.unavailableReason ?? undefined,
        chars: snapshot.text?.length ?? 0,
        truncated: snapshot.truncated,
      });
    });

    transaction(ctx.db, (tx) => {
      if (!isRunLive(tx, runId)) return;
      // Cascades to the run's group sources and their quotes.
      tx.delete(snapshots).where(eq(snapshots.runId, runId)).run();
      const ids = new Map<string, string>();
      for (const page of plan.pages) {
        const fields = fetched.get(page.normalizedUrl);
        if (!fields) continue;
        const row = tx
          .insert(snapshots)
          .values({ runId, url: page.url, normalizedUrl: page.normalizedUrl, sourceType: page.sourceType, ...fields })
          .returning({ id: snapshots.id })
          .get();
        ids.set(page.normalizedUrl, row.id);
      }
      for (const group of plan.groups) {
        group.sources.forEach((source, position) => {
          const snapshotId = ids.get(source.normalizedUrl);
          if (snapshotId) tx.insert(groupSources).values({ groupId: group.groupId, snapshotId, tier: source.tier, citedByCount: source.citedByCount, position }).run();
        });
      }
    });
    return NEXT_STAGE;
  },
};
