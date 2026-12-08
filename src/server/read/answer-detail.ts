import "server-only";
import { asc, eq, inArray } from "drizzle-orm";
import type { AnswerClaim, AnswerDetail } from "@/contract/answer-detail";
import { answerWarnings } from "@/domain/answer-errors";
import { groupBy } from "@/domain/collections";
import { pageStatement } from "@/domain/comparison";
import { brandMentioned, findMentions } from "@/domain/mentions";
import { pageLink } from "@/domain/text-fragment";
import { checkGroups } from "@/server/read/claims";
import type { Db } from "@/server/db/client";
import { answers, citations, claimGroups, claims, mentions, projects, prompts, runs } from "@/server/db/schema";
import { log } from "@/server/log";
import { loadEntities } from "@/server/projects/entities";

/**
 * This answer's claim mentions (one per group, in answer order), each with its group's status derived from
 * verified quotes (the same read as the Claims tab) and the spans of every claim of that group in this
 * answer. A claim whose span doesn't fit the answer text is left out and logged: nothing unverified is shown.
 */
function answerClaims(db: Db, answerId: string, plainText: string | null): AnswerClaim[] {
  const rows = db
    .select({ groupId: claims.groupId, text: claims.text, spanStart: claims.spanStart, spanEnd: claims.spanEnd })
    .from(claims)
    .where(eq(claims.answerId, answerId))
    .orderBy(asc(claims.position))
    .all()
    .filter((c) => {
      const fits = plainText !== null && c.spanStart >= 0 && c.spanEnd <= plainText.length && c.spanStart < c.spanEnd;
      if (!fits) log("warn", "answer.span_out_of_text", { answerId });
      return fits;
    });
  const byGroup = groupBy(
    rows.flatMap((c) => (c.groupId === null ? [] : [{ ...c, groupId: c.groupId }])),
    (c) => c.groupId,
  );
  if (byGroup.size === 0) return [];

  const groups = db.select({ id: claimGroups.id, checkStatus: claimGroups.checkStatus, outcome: claimGroups.outcome }).from(claimGroups).where(inArray(claimGroups.id, [...byGroup.keys()])).all();
  const checked = checkGroups(db, groups);
  return [...byGroup].flatMap(([groupId, members]): AnswerClaim[] => {
    const group = checked.get(groupId);
    const first = members[0];
    if (!group || !first) return [];
    const { status, decidedBy, sourcesDisagree, needsUpdate } = group.verdicts;
    const decider = status === "conflicting" ? group.pages.find((p) => p.view.id === decidedBy[0])?.view : undefined;
    // Only an http(s) page is named: the overlay shows its host ("linear.app disagrees").
    const deciderUrl = decider ? pageLink(decider) : null;
    return [
      {
        groupId,
        text: first.text,
        status,
        sourcesDisagree,
        needsUpdate,
        spans: members.map((c) => ({ start: c.spanStart, end: c.spanEnd })),
        pageSays: decider && deciderUrl ? { url: deciderUrl, value: pageStatement(decider, "conflicting") } : null,
      },
    ];
  });
}

/** One answer for the overlay. Null for an unknown id. */
export function getAnswerDetail(db: Db, answerId: string): AnswerDetail | null {
  // Named columns: the raw provider response (~25 KB) isn't shown.
  const a = db
    .select({
      id: answers.id,
      runId: answers.runId,
      promptId: answers.promptId,
      provider: answers.provider,
      modelId: answers.modelId,
      status: answers.status,
      errorType: answers.errorType,
      errorMessage: answers.errorMessage,
      retries: answers.retries,
      searches: answers.searches,
      createdAt: answers.createdAt,
      startedAt: answers.startedAt,
      finishedAt: answers.finishedAt,
      promptText: answers.promptText,
      plainText: answers.plainText,
      extractError: answers.extractError,
    })
    .from(answers)
    .where(eq(answers.id, answerId))
    .get();
  if (!a) return null;
  const run = db.select({ projectId: runs.projectId, status: runs.status }).from(runs).where(eq(runs.id, a.runId)).get();
  if (!run) return null;
  const project = db.select({ domain: projects.domain }).from(projects).where(eq(projects.id, run.projectId)).get();
  const entityList = loadEntities(db, run.projectId);
  const brand = entityList.find((e) => e.kind === "brand");
  if (!project || !brand) throw new Error(`project ${run.projectId} or its brand not found`);

  const currentPrompt = db.select({ text: prompts.text }).from(prompts).where(eq(prompts.id, a.promptId)).get();
  const counts = new Map(db.select({ entityId: mentions.entityId, count: mentions.count }).from(mentions).where(eq(mentions.answerId, a.id)).all().map((m) => [m.entityId, m.count]));
  const brandCount = counts.get(brand.id);

  return {
    id: a.id,
    projectId: run.projectId,
    runId: a.runId,
    promptId: a.promptId,
    provider: a.provider,
    modelId: a.modelId,
    status: a.status,
    errorType: a.errorType,
    warnings: answerWarnings(a.status, a.errorType, a.errorMessage),
    retries: a.retries,
    searches: a.searches,
    createdAt: a.createdAt,
    startedAt: a.startedAt,
    finishedAt: a.finishedAt,
    promptText: a.promptText,
    promptEdited: currentPrompt !== undefined && currentPrompt.text !== a.promptText,
    plainText: a.plainText,
    brand: { name: brand.name, domain: project.domain },
    brandSpans: a.plainText === null ? [] : findMentions(a.plainText, brand.aliases),
    mentionsBrand: brandMentioned(brandCount),
    competitorsNamed: entityList.filter((e) => e.kind === "competitor" && (counts.get(e.id) ?? 0) > 0).map((e) => e.name),
    extractFailed: a.extractError !== null,
    // Claims are judged at the end of a run: before that their groups have no outcome to show.
    claims: run.status === "succeeded" ? answerClaims(db, a.id, a.plainText) : null,
    citations: db
      .select({ id: citations.id, url: citations.url, title: citations.title, sourceType: citations.sourceType })
      .from(citations)
      .where(eq(citations.answerId, a.id))
      .orderBy(asc(citations.position))
      .all()
      .filter((c) => pageLink({ url: c.url, finalUrl: null }) !== null),
  };
}
