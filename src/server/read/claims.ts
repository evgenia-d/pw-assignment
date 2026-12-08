import "server-only";
import { asc, countDistinct, eq, inArray } from "drizzle-orm";
import type { ClaimGroupView, ClaimMention, ClaimsResponse, SnapshotResponse, SourceView } from "@/contract/claims";
import { type GroupVerdicts, groupVerdicts, verifyStoredSource } from "@/domain/claim-view";
import type { CheckStatus } from "@/domain/claims";
import { mentionCounts } from "@/domain/claim-mentions";
import { groupBy } from "@/domain/collections";
import { aiStatement } from "@/domain/comparison";
import { checkedChars, judgedText } from "@/domain/evidence";
import { pageLink } from "@/domain/text-fragment";
import type { Db } from "@/server/db/client";
import { answers, citations, claimGroups, claims, groupSources, projects, prompts, quotes, snapshots } from "@/server/db/schema";
import { log } from "@/server/log";
import { readablePageTexts } from "@/server/read/snapshot-text";
import { loadEntities } from "@/server/projects/entities";
import { latestSucceededRun } from "@/server/runs/latest";
import { answerModels } from "@/server/runs/answer-models";

type AnswerRow = Pick<typeof answers.$inferSelect, "id" | "provider" | "modelId" | "promptText" | "plainText">;
type ClaimRow = Pick<typeof claims.$inferSelect, "answerId" | "groupId" | "value" | "polarity" | "spanStart" | "spanEnd" | "position">;

/** A checked page as it may be shown, with the key its citations are matched on. */
export interface CheckedPage {
  view: SourceView;
  normalizedUrl: string;
}

/**
 * Every checked page of the given groups, in evidence-list order, with quotes re-verified against the
 * stored page text and the verdict, source value and rationale derived from the quotes that pass (hard
 * rule: nothing reaches the screen unverified). The one read path for sources: the Claims tab and the
 * answer overlay (Slice 8) both use it, so they can't disagree.
 */
export function loadCheckedPages(db: Db, groupIds: readonly string[]): Map<string, CheckedPage[]> {
  if (groupIds.length === 0) return new Map();
  const rows = db
    .select({
      id: groupSources.id,
      groupId: groupSources.groupId,
      snapshotId: groupSources.snapshotId,
      tier: groupSources.tier,
      verdict: groupSources.verdict,
      rationale: groupSources.rationale,
      sourceValue: groupSources.sourceValue,
      citedByCount: groupSources.citedByCount,
      url: snapshots.url,
      normalizedUrl: snapshots.normalizedUrl,
      finalUrl: snapshots.finalUrl,
      sourceType: snapshots.sourceType,
      status: snapshots.status,
      unavailableReason: snapshots.unavailableReason,
      truncated: snapshots.truncated,
    })
    .from(groupSources)
    .innerJoin(snapshots, eq(snapshots.id, groupSources.snapshotId))
    .where(inArray(groupSources.groupId, [...groupIds]))
    .orderBy(asc(groupSources.position))
    .all();
  const textBySnapshot = readablePageTexts(db, rows.map((s) => s.snapshotId));
  const quotesBySource =
    rows.length === 0
      ? new Map<string, never[]>()
      : groupBy(
          db
            .select({ id: quotes.id, groupSourceId: quotes.groupSourceId, text: quotes.text, label: quotes.label, start: quotes.start, end: quotes.end })
            .from(quotes)
            .where(inArray(quotes.groupSourceId, rows.map((s) => s.id)))
            .orderBy(asc(quotes.position))
            .all(),
          (q) => q.groupSourceId,
        );

  const pages = rows.map((s): CheckedPage & { groupId: string } => {
    const stored = (quotesBySource.get(s.id) ?? []).map(({ id, text, label, start, end }) => ({ id, text, label, start, end }));
    const pageText = textBySnapshot.get(s.snapshotId) ?? null;
    // Checked against the text the judge read (a cited page's first 15k characters; a prefix, so offsets hold).
    const judged = pageText === null ? null : judgedText(pageText, s.tier);
    const verified = verifyStoredSource({ id: s.id, tier: s.tier, verdict: s.verdict, sourceValue: s.sourceValue, rationale: s.rationale, quotes: stored }, judged);
    if (verified.dropped > 0 && pageText !== null) log("warn", "claims.quote_unverified", { groupSourceId: s.id, dropped: verified.dropped });
    return {
      groupId: s.groupId,
      normalizedUrl: s.normalizedUrl,
      view: {
        id: s.id,
        snapshotId: s.snapshotId,
        url: s.url,
        finalUrl: s.finalUrl,
        tier: s.tier,
        sourceType: s.sourceType,
        verdict: verified.verdict,
        unavailableReason: pageText === null ? s.unavailableReason : null,
        checkedChars: pageText === null ? null : checkedChars(s.tier, pageText.length, s.truncated),
        sourceValue: verified.sourceValue,
        rationale: verified.rationale,
        citedByCount: s.citedByCount,
        quotes: verified.quotes,
      },
    };
  });
  return groupBy(pages, (p) => p.groupId);
}

/** A group's status and deciding pages from its verified pages; logs when it differs from what the outcomes stage stored. */
export function verdictsOf(group: { id: string; checkStatus: CheckStatus; outcome: string | null }, pages: readonly CheckedPage[]): GroupVerdicts {
  const verdicts = groupVerdicts(group.checkStatus, pages.map((p) => p.view));
  if (group.checkStatus === "checked" && verdicts.status !== group.outcome) log("warn", "claims.outcome_mismatch", { groupId: group.id, stored: group.outcome, shown: verdicts.status });
  return verdicts;
}

export interface CheckedGroup {
  pages: CheckedPage[];
  verdicts: GroupVerdicts;
}

/**
 * Each group's verified pages and its status derived from them: the one way every screen (Claims, the
 * Prompts table, the answer overlay) learns a group's outcome, so they can't disagree.
 */
export function checkGroups(db: Db, groups: readonly { id: string; checkStatus: CheckStatus; outcome: string | null }[]): Map<string, CheckedGroup> {
  const pagesByGroup = loadCheckedPages(db, groups.map((g) => g.id));
  return new Map(
    groups.map((g) => {
      const pages = pagesByGroup.get(g.id) ?? [];
      return [g.id, { pages, verdicts: verdictsOf(g, pages) }];
    }),
  );
}

/** The answer sentence a claim's verified span covers ("" when the span no longer fits the text). */
function sentenceOf(c: ClaimRow, answerById: Map<string, AnswerRow>): string {
  const text = answerById.get(c.answerId)?.plainText;
  return text && c.spanEnd <= text.length ? text.slice(c.spanStart, c.spanEnd) : "";
}

/** One mention per answer (first claim of that answer in the group), with the answer sentence by offsets. */
function claimMentionsOf(members: readonly ClaimRow[], answerById: Map<string, AnswerRow>, citesOf: (answerId: string) => { url: string }[]): ClaimMention[] {
  const seen = new Set<string>();
  return members.flatMap((c) => {
    const a = answerById.get(c.answerId);
    if (!a || seen.has(a.id)) return [];
    seen.add(a.id);
    if (a.plainText === null || c.spanEnd > a.plainText.length) {
      log("warn", "claims.span_out_of_text", { answerId: a.id });
      return [];
    }
    return [{ answerId: a.id, provider: a.provider, modelId: a.modelId, promptText: a.promptText, sentence: a.plainText.slice(c.spanStart, c.spanEnd), cites: citesOf(a.id) }];
  });
}

/**
 * The Claims tab for the latest succeeded run: every group with its outcome, counts, sources (quotes
 * re-verified against the stored page text), Decided by, own pages that disagree, and its mentions.
 * Null for an unknown project.
 */
/**
 * How many groups getClaims lists for a run (the Claims tab count), without re-verifying any quote. Must
 * follow getClaims' skip rule: a group with no claims left isn't listed.
 */
export function listedClaimGroupCount(db: Db, runId: string): number {
  return (
    db
      .select({ n: countDistinct(claims.groupId) })
      .from(claims)
      .innerJoin(claimGroups, eq(claimGroups.id, claims.groupId))
      .where(eq(claimGroups.runId, runId))
      .get()?.n ?? 0
  );
}

export function getClaims(db: Db, projectId: string): ClaimsResponse | null {
  const project = db.select({ domain: projects.domain }).from(projects).where(eq(projects.id, projectId)).get();
  if (!project) return null;
  const brand = loadEntities(db, projectId).find((e) => e.kind === "brand");
  if (!brand) throw new Error(`project ${projectId} has no brand entity`);
  const brandView = { name: brand.name, domain: project.domain };

  const run = latestSucceededRun(db, projectId);
  if (!run) return { run: null, brand: brandView, providers: [], groups: [] };

  const answerRows: AnswerRow[] = db
    .select({ id: answers.id, provider: answers.provider, modelId: answers.modelId, promptText: answers.promptText, plainText: answers.plainText })
    .from(answers)
    .innerJoin(prompts, eq(prompts.id, answers.promptId))
    .where(eq(answers.runId, run.id))
    // Prompt order, then model order, as the pipeline stages read them: every answer of a run shares one
    // createdAt, so ordering by it would fall back to random ids.
    .orderBy(asc(prompts.position), asc(answers.provider))
    .all();
  const answerIds = answerRows.map((a) => a.id);
  const answerById = new Map(answerRows.map((a) => [a.id, a]));
  const answerOrder = new Map(answerIds.map((id, i) => [id, i]));
  const providers = answerModels(answerRows);

  const groupRows = db.select().from(claimGroups).where(eq(claimGroups.runId, run.id)).orderBy(asc(claimGroups.position)).all();
  const groupIds = groupRows.map((g) => g.id);
  const quotesDropped = groupRows.reduce((sum, g) => sum + g.quotesDropped, 0);
  const runView = { id: run.id, createdAt: run.createdAt, finishedAt: run.finishedAt, groupingFailed: run.groupingFailed, claimsRejected: run.claimsRejected, quotesDropped };
  if (groupRows.length === 0) return { run: runView, brand: brandView, providers, groups: [] };

  const claimRows: ClaimRow[] = db
    .select({ answerId: claims.answerId, groupId: claims.groupId, value: claims.value, polarity: claims.polarity, spanStart: claims.spanStart, spanEnd: claims.spanEnd, position: claims.position })
    .from(claims)
    .where(inArray(claims.groupId, groupIds))
    .all()
    // Answer order, then claim order within the answer: the group's "first claim" is stable.
    .sort((a, b) => (answerOrder.get(a.answerId) ?? 0) - (answerOrder.get(b.answerId) ?? 0) || a.position - b.position);
  const claimsByGroup = groupBy(claimRows, (c) => c.groupId);
  const checked = checkGroups(db, groupRows);
  const citationsByAnswer = groupBy(
    db.select({ answerId: citations.answerId, url: citations.url, normalizedUrl: citations.normalizedUrl }).from(citations).where(inArray(citations.answerId, answerIds)).orderBy(asc(citations.position)).all(),
    (c) => c.answerId,
  );

  const groups = groupRows.flatMap((g): ClaimGroupView[] => {
    const members = claimsByGroup.get(g.id) ?? [];
    const first = members[0];
    // A group with no claims left (e.g. its answer was deleted) has nothing to show. listedClaimGroupCount follows this rule.
    if (!first) return [];
    const { pages, verdicts } = checked.get(g.id) ?? { pages: [], verdicts: verdictsOf(g, []) };

    // "cites site ↗" on a mention: the answer's citations that are among this group's checked pages.
    const checkedUrls = new Set(pages.map((p) => p.normalizedUrl));
    const citesOf = (answerId: string) =>
      (citationsByAnswer.get(answerId) ?? []).flatMap((c) => {
        const url = checkedUrls.has(c.normalizedUrl) ? pageLink({ url: c.url, finalUrl: null }) : null;
        return url ? [{ url }] : [];
      });

    return [
      {
        id: g.id,
        canonicalText: g.canonicalText,
        category: g.category,
        status: verdicts.status,
        checkError: verdicts.status === "check_failed" ? (g.checkError ?? "This claim wasn't checked") : null,
        aiStatement: aiStatement({ value: first.value, polarity: first.polarity, canonicalText: g.canonicalText, sentence: sentenceOf(first, answerById) }),
        thirdPartyOnly: verdicts.thirdPartyOnly,
        thirdPartyDisagrees: verdicts.thirdPartyDisagrees,
        needsUpdate: verdicts.needsUpdate,
        sourcesDisagree: verdicts.sourcesDisagree,
        mentions: mentionCounts(
          members.flatMap((c) => {
            const a = answerById.get(c.answerId);
            return a ? [{ answerId: a.id, provider: a.provider }] : [];
          }),
        ),
        sources: pages.map((p) => p.view),
        decidedBy: verdicts.decidedBy,
        pagesDisagree: verdicts.pagesDisagree,
        thirdPartyDisagreeing: verdicts.thirdPartyDisagreeing,
        claimMentions: claimMentionsOf(members, answerById, citesOf),
      },
    ];
  });

  return { run: runView, brand: brandView, providers, groups };
}

/**
 * A stored page's text and fetch time (the Snapshot dialog). The dialog marks the quote it was opened for
 * by that quote's offsets, after checking them against this text. Null for an unknown id.
 */
export function getSnapshot(db: Db, snapshotId: string): SnapshotResponse | null {
  const s = db.select().from(snapshots).where(eq(snapshots.id, snapshotId)).get();
  if (!s) return null;
  const text = s.status === "ok" ? s.text : null;
  return { id: s.id, url: s.url, finalUrl: s.finalUrl, fetchedAt: s.fetchedAt, truncated: s.truncated, text, unavailableReason: text === null ? s.unavailableReason : null };
}
