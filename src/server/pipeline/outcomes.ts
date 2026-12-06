import "server-only";
import { asc, eq, inArray } from "drizzle-orm";
import { type CheckedSource, outcomeFor } from "@/domain/verdicts";
import { transaction } from "@/server/db/client";
import { claimGroups, groupSources } from "@/server/db/schema";
import { NEXT_STAGE, type PipelineStage } from "@/server/runs/context";
import { isRunLive } from "@/server/runs/live";

const NO_OUTCOME = { outcome: null, thirdPartyOnly: false, thirdPartyDisagrees: false, needsUpdate: false };

/**
 * Stage 7 (SPEC Definitions "Outcome"): each checked group's outcome and flags, computed in code from
 * the stored per-source verdicts (an unavailable page has none and is excluded). A group whose check
 * failed gets no outcome: it is "Couldn't check" and stays out of the score. One transaction.
 */
export const outcomesStage: PipelineStage = {
  name: "outcomes",
  run(ctx, runId) {
    transaction(ctx.db, (tx) => {
      if (!isRunLive(tx, runId)) return;
      const groups = tx.select({ id: claimGroups.id, checkStatus: claimGroups.checkStatus }).from(claimGroups).where(eq(claimGroups.runId, runId)).all();
      if (groups.length === 0) return;
      const sources = tx
        .select({ groupId: groupSources.groupId, tier: groupSources.tier, verdict: groupSources.verdict })
        .from(groupSources)
        .where(inArray(groupSources.groupId, groups.map((g) => g.id)))
        .orderBy(asc(groupSources.position))
        .all();
      const byGroup = new Map<string, CheckedSource[]>();
      for (const s of sources) byGroup.set(s.groupId, [...(byGroup.get(s.groupId) ?? []), s]);
      for (const g of groups) {
        const fields = g.checkStatus === "checked" ? outcomeFor(byGroup.get(g.id) ?? []) : NO_OUTCOME;
        tx.update(claimGroups).set(fields).where(eq(claimGroups.id, g.id)).run();
      }
    });
    return Promise.resolve(NEXT_STAGE);
  },
};
