import "server-only";
import { asc, eq, inArray } from "drizzle-orm";
import { type GroupingInputClaim, type GroupingOutput, groupingOutputSchema } from "@/contract/llm/grouping";
import { type Group, type GroupableClaim, guardGroups, ungrouped } from "@/domain/grouping-guard";
import { modelsFor } from "@/server/config/models";
import { transaction } from "@/server/db/client";
import { answers, claimGroups, claims, prompts, runs } from "@/server/db/schema";
import { callRecorded } from "@/server/llm/recorded-call";
import { log } from "@/server/log";
import { brandForRun } from "@/server/projects/entities";
import { groupRequest } from "@/server/prompts/group";
import { NEXT_STAGE, type PipelineStage, type RunContext } from "@/server/runs/context";
import { isRunLive } from "@/server/runs/live";

const TIMEOUT_MS = 180_000;

interface RunClaim extends GroupableClaim {
  subject: string;
  attribute: string;
  qualifiers: string[];
}

function parseQualifiers(json: string): string[] {
  const parsed: unknown = JSON.parse(json);
  return Array.isArray(parsed) ? parsed.filter((q): q is string => typeof q === "string") : [];
}

function loadClaims(ctx: RunContext, runId: string): { brand: string; claims: RunClaim[] } {
  const brand = brandForRun(ctx.db, runId);
  const rows = ctx.db
    .select({ claim: claims })
    .from(claims)
    .innerJoin(answers, eq(answers.id, claims.answerId))
    .innerJoin(prompts, eq(prompts.id, answers.promptId))
    .where(eq(answers.runId, runId))
    .orderBy(asc(prompts.position), asc(answers.provider), asc(claims.position))
    .all();
  return {
    brand: brand.name,
    claims: rows.map(({ claim: c }) => ({
      id: c.id,
      text: c.text,
      value: c.value,
      polarity: c.polarity,
      category: c.category,
      subject: c.subject,
      attribute: c.attribute,
      qualifiers: parseQualifiers(c.qualifiers),
    })),
  };
}

/**
 * The model's groups, guarded; null when the call failed twice (cut off, invalid, provider error).
 * The model sees short ids ("c1"), not row UUIDs: fewer tokens, and nothing it can't copy exactly.
 */
async function proposeGroups(ctx: RunContext, runId: string, brand: string, runClaims: RunClaim[]): Promise<Group[] | null> {
  const model = modelsFor(ctx.tier).group;
  const shortIds = runClaims.map((_, i) => `c${String(i + 1)}`);
  const input: GroupingInputClaim[] = runClaims.map((c, i) => ({
    id: shortIds[i] ?? "",
    text: c.text,
    subject: c.subject,
    attribute: c.attribute,
    value: c.value,
    polarity: c.polarity,
    qualifiers: c.qualifiers,
  }));
  const result = await callRecorded<GroupingOutput>(
    ctx,
    { runId, step: "group", provider: "anthropic", modelId: model.modelId },
    {
      attempt: (signal) => ctx.checkLlm.generate(groupRequest(model, brand, input), signal),
      timeoutMs: TIMEOUT_MS,
      schema: groupingOutputSchema,
    },
  );
  if (!result.ok) {
    log("warn", "group.failed", { runId, kind: result.kind, message: result.message });
    return null;
  }
  const toRowId = new Map(shortIds.map((s, i) => [s, runClaims[i]?.id ?? ""]));
  const proposed = result.value.groups.map((g) => ({
    canonicalText: g.canonicalText,
    // An id the model made up maps to nothing and is ignored by the guard.
    claimIds: g.claimIds.map((id) => toRowId.get(id) ?? ""),
  }));
  return guardGroups(proposed, runClaims);
}

/**
 * Stage 4: one grouping call over the run's claims (SPEC "Grouping"), then the code guard splits any
 * group whose values or polarity differ. When the call fails after its retry, every claim becomes its own
 * group and the run is flagged (Claims tab banner): users always see their claims. One transaction
 * replaces the run's groups and points each claim at its group.
 */
export const groupStage: PipelineStage = {
  name: "group",
  async run(ctx, runId) {
    const { brand, claims: runClaims } = loadClaims(ctx, runId);
    // Nothing to group with fewer than two claims: no paid call.
    const groups = runClaims.length < 2 ? ungrouped(runClaims) : await proposeGroups(ctx, runId, brand, runClaims);
    const final = groups ?? ungrouped(runClaims);

    transaction(ctx.db, (tx) => {
      if (!isRunLive(tx, runId)) return;
      tx.delete(claimGroups).where(eq(claimGroups.runId, runId)).run();
      final.forEach((g, position) => {
        const row = tx
          .insert(claimGroups)
          .values({ runId, canonicalText: g.canonicalText, category: g.category, position })
          .returning({ id: claimGroups.id })
          .get();
        tx.update(claims).set({ groupId: row.id }).where(inArray(claims.id, g.claimIds)).run();
      });
      tx.update(runs).set({ groupingFailed: groups === null }).where(eq(runs.id, runId)).run();
    });
    return NEXT_STAGE;
  },
};
