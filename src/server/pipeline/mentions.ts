import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { countMentions } from "@/domain/mentions";
import { transaction } from "@/server/db/client";
import { answers, mentions, runs } from "@/server/db/schema";
import { loadEntities } from "@/server/projects/entities";
import { NEXT_STAGE, type PipelineStage } from "@/server/runs/context";

/**
 * Stage 2: count mentions of the brand and every competitor in each successful answer's plainText,
 * one row per answer × entity (0 = scanned, not mentioned). Replaces the run's mention rows in one
 * transaction, so re-running the stage never doubles them. Pure matching, no model calls.
 */
export const mentionsStage: PipelineStage = {
  name: "mentions",
  run(ctx, runId) {
    transaction(ctx.db, (tx) => {
      const run = tx.select({ projectId: runs.projectId }).from(runs).where(eq(runs.id, runId)).get();
      if (!run) throw new Error(`run ${runId} not found`);
      const entityList = loadEntities(tx, run.projectId);
      const answered = tx
        .select({ id: answers.id, plainText: answers.plainText })
        .from(answers)
        .where(and(eq(answers.runId, runId), eq(answers.status, "succeeded")))
        .all();

      tx.delete(mentions)
        .where(inArray(mentions.answerId, tx.select({ id: answers.id }).from(answers).where(eq(answers.runId, runId))))
        .run();
      for (const answer of answered) {
        for (const entity of entityList) {
          tx.insert(mentions)
            .values({ answerId: answer.id, entityId: entity.id, count: countMentions(answer.plainText ?? "", entity.aliases) })
            .run();
        }
      }
    });
    return Promise.resolve(NEXT_STAGE);
  },
};
