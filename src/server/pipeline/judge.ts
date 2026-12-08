import "server-only";
import { asc, eq, inArray } from "drizzle-orm";
import { type JudgeOutput, judgeOutputSchema } from "@/contract/llm/judge";
import { parseQualifiers } from "@/domain/claims";
import { judgedText } from "@/domain/evidence";
import type { EvidenceTier } from "@/domain/evidence-vocab";
import { type JudgedPage, failedQuotes, judgePages } from "@/domain/quotes";
import type { FailureKind } from "@/domain/retry";
import { modelsFor } from "@/server/config/models";
import { eachLimited } from "@/server/concurrency";
import { transaction } from "@/server/db/client";
import { claimGroups, claims, groupSources, quotes, snapshots } from "@/server/db/schema";
import { callRecorded } from "@/server/llm/recorded-call";
import { log } from "@/server/log";
import { brandForRun } from "@/server/projects/entities";
import { type JudgeClaim, judgeRequest, judgeRetryRequest, numberPages } from "@/server/llm/prompts/judge";
import { readablePageTexts } from "@/server/read/snapshot-text";
import { NEXT_STAGE, type PipelineStage, type RunContext } from "@/server/runs/context";
import { isRunLive } from "@/server/runs/live";
import { JUDGE_TIMEOUT_MS } from "@/server/config/timeouts";
import { countChecked, startCheckProgress } from "@/server/runs/progress";

/** Concurrent judge calls after the first (one provider: Anthropic). */
const CONCURRENCY = 3;
/** Opus at effort high over ~21k tokens of pages; Spike B took 2–6 s on 5k. */

interface Source {
  id: string;
  tier: EvidenceTier;
  /** Null when the page is unavailable: it isn't sent and gets no verdict. */
  text: string | null;
  url: string;
}

interface Group {
  id: string;
  claim: JudgeClaim;
  /** In position order: own pages (configured order), then cited third-party pages. */
  sources: Source[];
}

/** A source's result; `judged` null = the page was unavailable. */
type SourceResult = { id: string; judged: JudgedPage | null };

type GroupResult = { id: string; ok: true; sources: SourceResult[]; unmatched: number } | { id: string; ok: false; kind: FailureKind };

function loadGroups(ctx: RunContext, runId: string): Group[] {
  const groupRows = ctx.db.select().from(claimGroups).where(eq(claimGroups.runId, runId)).orderBy(asc(claimGroups.position)).all();
  if (groupRows.length === 0) return [];
  const groupIds = groupRows.map((g) => g.id);
  const claimRows = ctx.db
    .select({ groupId: claims.groupId, qualifiers: claims.qualifiers })
    .from(claims)
    .where(inArray(claims.groupId, groupIds))
    .orderBy(asc(claims.position))
    .all();
  const sourceRows = ctx.db
    .select({ id: groupSources.id, groupId: groupSources.groupId, tier: groupSources.tier, snapshotId: groupSources.snapshotId, url: snapshots.normalizedUrl })
    .from(groupSources)
    .innerJoin(snapshots, eq(snapshots.id, groupSources.snapshotId))
    .where(inArray(groupSources.groupId, groupIds))
    .orderBy(asc(groupSources.position))
    .all();
  const textBySnapshot = readablePageTexts(ctx.db, sourceRows.map((s) => s.snapshotId));

  return groupRows.map((g) => {
    // Qualifiers from any of the group's claims, deduped in claim order (accepted risk: the guard groups
    // by value, so two claims could carry different conditions).
    const qualifiers = [...new Set(claimRows.filter((c) => c.groupId === g.id).flatMap((c) => parseQualifiers(c.qualifiers)))];
    const sources = sourceRows
      .filter((s) => s.groupId === g.id)
      .map((s) => {
        // What the judge reads (a cited page's first 15k characters); quotes are checked against the same text.
        const text = textBySnapshot.get(s.snapshotId);
        return { id: s.id, tier: s.tier, url: s.url, text: text === undefined ? null : judgedText(text, s.tier) };
      });
    return { id: g.id, claim: { text: g.canonicalText, qualifiers }, sources };
  });
}

type Readable = Source & { text: string };

async function judgeGroup(ctx: RunContext, runId: string, brand: string, group: Group): Promise<GroupResult> {
  const readable = group.sources.filter((s): s is Readable => s.text !== null);
  const { own, cited } = numberPages(
    readable.filter((s) => s.tier === "own"),
    readable.filter((s) => s.tier === "third_party"),
  );
  const pages = [...own, ...cited];
  // No readable page: nothing to ask, so no paid call (the outcome is Inconclusive).
  if (pages.length === 0) return { id: group.id, ok: true, sources: group.sources.map((s) => ({ id: s.id, judged: null })), unmatched: 0 };
  const pageTexts = new Map(pages.map((p) => [p.id, p.text]));

  const model = modelsFor(ctx.tier).judge;
  const target = { runId, groupId: group.id, step: "judge" as const, provider: "anthropic" as const, modelId: model.modelId };
  const first = await callRecorded<JudgeOutput>(ctx, target, {
    attempt: (signal) => ctx.checkLlm.generate(judgeRequest(model, brand, group.claim, own, cited), signal),
    timeoutMs: JUDGE_TIMEOUT_MS,
    schema: judgeOutputSchema,
  });
  if (!first.ok) {
    log("warn", "judge.failed", { runId, groupId: group.id, kind: first.kind, message: first.message });
    return { id: group.id, ok: false, kind: first.kind };
  }

  // Quotes that didn't verify get one retry that lists them (SPEC "Quotes").
  const failed = failedQuotes(pageTexts, first.value.sources);
  let retrySources: JudgeOutput["sources"] | null = null;
  if (failed.length > 0) {
    const retry = await callRecorded<JudgeOutput>(ctx, target, {
      attempt: (signal) => ctx.checkLlm.generate(judgeRetryRequest(model, brand, group.claim, own, cited, failed), signal),
      timeoutMs: JUDGE_TIMEOUT_MS,
      schema: judgeOutputSchema,
    });
    // A failed retry keeps the first pass: its verified quotes still stand, the rest are dropped.
    if (retry.ok) retrySources = retry.value.sources;
    else log("warn", "judge.retry_failed", { runId, groupId: group.id, kind: retry.kind });
  }

  const judged = judgePages(pageTexts, first.value.sources, retrySources);
  if (judged.unmatched > 0) log("warn", "judge.unknown_page", { runId, groupId: group.id, quotes: judged.unmatched });
  const pageIdOf = new Map(pages.map((p) => [p.source.id, p.id]));
  const sources = group.sources.map((s): SourceResult => {
    const pageId = pageIdOf.get(s.id);
    return { id: s.id, judged: pageId === undefined ? null : (judged.byPage.get(pageId) ?? null) };
  });
  return { id: group.id, ok: true, sources, unmatched: judged.unmatched };
}

/** Every judge call in the run failed (e.g. an outage): the previous succeeded run keeps feeding metrics. */
const NO_CHECK = "Couldn't check any claim";

/** Fixed text for the group row; the detail is in the log. */
function checkError(kind: FailureKind): string {
  return kind === "invalid_response" ? "The fact-check model's answer couldn't be read" : "The fact-check model couldn't be reached";
}

/**
 * Stage 6 (SPEC "Verdicts and outcomes"): one judge call per claim group, with every readable own page
 * as one prompt-cached bundle plus the group's readable cited pages. Quotes are verified in code (a quote
 * not on its page gets one retry, then is dropped and counted); each page's verdict comes from its
 * verified quote labels. A group whose judge call fails is "check failed". The first group is judged
 * alone so its call writes the cache the others read. Calls run first; one transaction then replaces the
 * run's quotes and verdicts. When every judge call failed, the run fails instead.
 */
export const judgeStage: PipelineStage = {
  name: "judge",
  async run(ctx, runId) {
    const groups = loadGroups(ctx, runId);
    if (groups.length === 0) return NEXT_STAGE;
    const brand = brandForRun(ctx.db, runId).name;
    const results: GroupResult[] = [];
    startCheckProgress(runId, groups.length);
    const judgeInto = async (group: Group) => {
      results.push(await judgeGroup(ctx, runId, brand, group));
      countChecked(runId);
    };
    const [firstGroup, ...rest] = groups;
    if (firstGroup) await judgeInto(firstGroup);
    await eachLimited(rest, CONCURRENCY, judgeInto);
    // SPEC Edge cases: no claim could be checked → the run fails, so it can't replace the previous run.
    if (results.length > 0 && results.every((r) => !r.ok)) return { failRun: NO_CHECK };

    transaction(ctx.db, (tx) => {
      if (!isRunLive(tx, runId)) return;
      const sourceIds = groups.flatMap((g) => g.sources.map((s) => s.id));
      if (sourceIds.length > 0) tx.delete(quotes).where(inArray(quotes.groupSourceId, sourceIds)).run();
      for (const result of results) {
        if (!result.ok) {
          tx.update(groupSources).set({ verdict: null, rationale: null, sourceValue: null }).where(eq(groupSources.groupId, result.id)).run();
          tx.update(claimGroups).set({ checkStatus: "failed", checkError: checkError(result.kind), quotesDropped: 0 }).where(eq(claimGroups.id, result.id)).run();
          continue;
        }
        let dropped = result.unmatched;
        for (const s of result.sources) {
          dropped += s.judged?.dropped ?? 0;
          tx.update(groupSources)
            .set({ verdict: s.judged?.verdict ?? null, rationale: s.judged?.rationale ?? null, sourceValue: s.judged?.sourceValue ?? null })
            .where(eq(groupSources.id, s.id))
            .run();
          s.judged?.quotes.forEach((q, position) => {
            tx.insert(quotes).values({ groupSourceId: s.id, text: q.text, label: q.label, start: q.start, end: q.end, position }).run();
          });
        }
        tx.update(claimGroups).set({ checkStatus: "checked", checkError: null, quotesDropped: dropped }).where(eq(claimGroups.id, result.id)).run();
      }
    });
    return NEXT_STAGE;
  },
};
