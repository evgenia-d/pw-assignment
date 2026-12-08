import "server-only";
import { and, asc, eq, gt, inArray } from "drizzle-orm";
import { type ExtractionOutput, extractionOutputSchema } from "@/contract/llm/extraction";
import type { Alias } from "@/domain/aliases";
import { type AnswerInput, type VerifiedClaim, verifyClaims } from "@/domain/claims";
import type { FailureKind } from "@/domain/retry";
import { modelsFor } from "@/server/config/models";
import { eachLimited } from "@/server/concurrency";
import { type Db, transaction } from "@/server/db/client";
import { answers, claimGroups, claims, mentions, prompts, runs } from "@/server/db/schema";
import { callRecorded } from "@/server/llm/recorded-call";
import { log } from "@/server/log";
import { brandForRun } from "@/server/projects/entities";
import { extractRequest } from "@/server/llm/prompts/extract";
import { NEXT_STAGE, type PipelineStage, type RunContext } from "@/server/runs/context";
import { EXTRACT_TIMEOUT_MS } from "@/server/config/timeouts";
import { isRunLive } from "@/server/runs/live";

/** Concurrent extraction calls (one provider: Anthropic). */
const CONCURRENCY = 3;
/** SPEC: 120s per call, as for answers. */

type Extraction =
  | { ok: true; claims: VerifiedClaim[]; rejected: number }
  | { ok: false; kind: FailureKind };

/** One answer to extract: its question (the prompt as asked) gives an implied subject, never a fact. */
type Target = { id: string } & AnswerInput;

interface Brand {
  name: string;
  aliases: Alias[];
}

/** No answer's extraction worked: the run must not replace the previous run's claims (SPEC Edge cases). */
const NO_EXTRACTION = "Couldn't extract claims from any answer";

/**
 * The brand and the run's succeeded answers that mention it, in prompt order. Reads the run's own mention
 * rows, so every run kind must run the mentions stage first (a Re-check recounts them; settings saves are
 * refused during a run): without them this finds no answers and the run still succeeds.
 */
function loadTargets(db: Db, runId: string): { brand: Brand; targets: Target[] } {
  const brand = brandForRun(db, runId);
  const rows = db
    .select({ id: answers.id, question: answers.promptText, plainText: answers.plainText })
    .from(answers)
    .innerJoin(mentions, and(eq(mentions.answerId, answers.id), eq(mentions.entityId, brand.id)))
    .innerJoin(prompts, eq(prompts.id, answers.promptId))
    .where(and(eq(answers.runId, runId), eq(answers.status, "succeeded"), gt(mentions.count, 0)))
    .orderBy(asc(prompts.position), asc(answers.provider))
    .all();
  return { brand: { name: brand.name, aliases: brand.aliases }, targets: rows.flatMap((r) => (r.plainText ? [{ id: r.id, question: r.question, plainText: r.plainText }] : [])) };
}

async function extractOne(ctx: RunContext, runId: string, brand: Brand, target: Target): Promise<Extraction> {
  const model = modelsFor(ctx.tier).extract;
  const result = await callRecorded<ExtractionOutput>(
    ctx,
    { runId, answerId: target.id, step: "extract", provider: "anthropic", modelId: model.modelId },
    {
      attempt: (signal) => ctx.checkLlm.generate(extractRequest(model, brand.name, target), signal),
      timeoutMs: EXTRACT_TIMEOUT_MS,
      schema: extractionOutputSchema,
    },
  );
  if (!result.ok) {
    log("warn", "extract.failed", { runId, answerId: target.id, kind: result.kind, message: result.message });
    return { ok: false, kind: result.kind };
  }
  const verified = verifyClaims(target, result.value.claims, brand.aliases);
  if (verified.capped > 0) log("info", "extract.capped", { runId, answerId: target.id, capped: verified.capped });
  return { ok: true, claims: verified.claims, rejected: verified.rejected };
}

/**
 * Stage 3: one extraction call per succeeded answer that mentions the brand (SPEC "Claims"). Each
 * claim's span is verified in the answer's plainText and its text must name the brand; otherwise the
 * claim is rejected and counted. Calls run first; then one transaction replaces the run's claims (and its
 * groups, which point at them), so a re-run of the stage never doubles rows. An answer whose extraction
 * failed keeps the failure kind; when every extraction failed, the run fails.
 */
export const extractStage: PipelineStage = {
  name: "extract",
  async run(ctx, runId) {
    const { brand, targets } = loadTargets(ctx.db, runId);
    const results = new Map<string, Extraction>();
    await eachLimited(targets, CONCURRENCY, async (target) => {
      results.set(target.id, await extractOne(ctx, runId, brand, target));
    });

    transaction(ctx.db, (tx) => {
      if (!isRunLive(tx, runId)) return;
      const runAnswers = tx.select({ id: answers.id }).from(answers).where(eq(answers.runId, runId));
      tx.delete(claimGroups).where(eq(claimGroups.runId, runId)).run();
      tx.delete(claims).where(inArray(claims.answerId, runAnswers)).run();
      tx.update(answers).set({ extractError: null }).where(eq(answers.runId, runId)).run();

      let rejected = 0;
      for (const [answerId, result] of results) {
        if (!result.ok) {
          tx.update(answers).set({ extractError: result.kind }).where(eq(answers.id, answerId)).run();
          continue;
        }
        rejected += result.rejected;
        result.claims.forEach((c, position) => {
          tx.insert(claims)
            .values({
              answerId,
              text: c.text,
              category: c.category,
              subject: c.subject,
              attribute: c.attribute,
              value: c.value,
              polarity: c.polarity,
              qualifiers: JSON.stringify(c.qualifiers),
              spanStart: c.spanStart,
              spanEnd: c.spanEnd,
              position,
            })
            .run();
        });
      }
      tx.update(runs).set({ claimsRejected: rejected }).where(eq(runs.id, runId)).run();
    });

    const anyExtracted = [...results.values()].some((r) => r.ok);
    return targets.length > 0 && !anyExtracted ? { failRun: NO_EXTRACTION } : NEXT_STAGE;
  },
};
