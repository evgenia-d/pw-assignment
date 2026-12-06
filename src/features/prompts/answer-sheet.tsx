"use client";
import { ChevronDown, TriangleAlert, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { AnswerClaim, AnswerDetail } from "@/contract/answer-detail";
import { type UnderlineKind, answerSegments } from "@/domain/answer-segments";
import type { Provider } from "@/domain/runs";
import { cn } from "@/lib/utils";
import { ErrorCard } from "@/ui/error-card";
import { dateTime, hostOf, plural } from "@/ui/format";
import { PROVIDER_LABELS, SOURCE_TYPE_LABELS, failureLabel } from "@/ui/labels";
import { claimsHref } from "@/ui/links";
import { ModalDialog } from "@/ui/modal-dialog";
import { SourceLink } from "@/ui/source-link";
import { OUTCOME_ORDER, outcomeStatus } from "@/ui/status-map";
import type { ApiState } from "@/ui/use-api";

/** Longest page value shown inline ("linear.app says $10"); a longer one reads "linear.app disagrees". */
const MAX_INLINE_VALUE = 60;

const UNDERLINE_CLASS: Record<UnderlineKind, string> = {
  conflicting: "underline decoration-wavy decoration-outcome-conflicting decoration-[1.5px] underline-offset-4",
  inconclusive: "underline decoration-dotted decoration-outcome-inconclusive decoration-2 underline-offset-4",
};

function claimNote(c: AnswerClaim): string {
  if (c.status === "conflicting") {
    if (!c.pageSays) return "A checked page disagrees";
    const host = hostOf(c.pageSays.url);
    return c.pageSays.value && c.pageSays.value.length <= MAX_INLINE_VALUE ? `${host} says ${c.pageSays.value}` : `${host} disagrees`;
  }
  if (c.status === "inconclusive") return c.sourcesDisagree ? "Third-party pages disagree" : "Not stated on any checked page";
  if (c.status === "check_failed") return "Couldn't check this claim";
  return "";
}

function claimHref(projectId: string, c: AnswerClaim): string {
  return claimsHref(projectId, { outcome: c.status, claim: c.groupId });
}

function ClaimLink({ projectId, claim, note }: { projectId: string; claim: AnswerClaim; note: boolean }) {
  const s = outcomeStatus[claim.status];
  const Icon = s.icon;
  return (
    <li>
      <Link href={claimHref(projectId, claim)} className="grid grid-cols-[16px_minmax(0,1fr)] gap-x-2.5 gap-y-0.5 rounded-md py-2 hover:bg-muted/60">
        <Icon className={cn("mt-0.5 size-4", s.textClass)} aria-hidden="true" />
        <span className="text-[13.5px]">
          <span className="sr-only">{s.label}: </span>
          {claim.text}
        </span>
        {note ? <span className={cn("col-start-2 text-[12.5px]", claim.status === "conflicting" ? s.textClass : "text-muted-foreground")}>{claimNote(claim)}</span> : null}
      </Link>
    </li>
  );
}

function ClaimsSection({ detail, claims }: { detail: AnswerDetail; claims: AnswerClaim[] }) {
  const [showConfirmed, setShowConfirmed] = useState(false);
  const problems = OUTCOME_ORDER.filter((s) => s !== "confirmed").flatMap((status) => claims.filter((c) => c.status === status));
  const confirmed = claims.filter((c) => c.status === "confirmed");
  const summary = OUTCOME_ORDER.filter((s) => s !== "confirmed")
    .map((status) => [status, problems.filter((c) => c.status === status).length] as const)
    .filter(([, n]) => n > 0)
    .map(([status, n]) => `${n} ${outcomeStatus[status].label.toLowerCase()}`)
    .join(" · ");

  if (claims.length === 0) return null;
  return (
    <section aria-labelledby="answer-claims" className="border-b px-6 pb-2 pt-4">
      <h3 id="answer-claims" className="text-[13px] font-semibold">
        {summary || "No problems found"}
      </h3>
      {problems.length > 0 ? (
        <ul>
          {problems.map((c) => (
            <ClaimLink key={c.groupId} projectId={detail.projectId} claim={c} note />
          ))}
        </ul>
      ) : null}
      {confirmed.length > 0 ? (
        <>
          <button
            type="button"
            aria-expanded={showConfirmed}
            onClick={() => {
              setShowConfirmed((v) => !v);
            }}
            className="my-1 inline-flex items-center gap-1.5 rounded py-1 text-[12.5px] text-foreground/70 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronDown className={cn("size-3.5 transition-transform", !showConfirmed && "-rotate-90")} aria-hidden="true" />
            {plural(confirmed.length, "confirmed claim")}
          </button>
          {showConfirmed ? (
            <ul>
              {confirmed.map((c) => (
                <ClaimLink key={c.groupId} projectId={detail.projectId} claim={c} note={false} />
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

/** The answer text (rendered as text): brand highlighted, problem claims underlined by their stored offsets. */
function AnswerText({ detail, text }: { detail: AnswerDetail; text: string }) {
  const underlines = (detail.claims ?? []).flatMap((c) =>
    c.status === "conflicting" || c.status === "inconclusive" ? c.spans.map((s) => ({ ...s, kind: c.status as UnderlineKind })) : [],
  );
  const segments = answerSegments(text, { brand: detail.brandSpans, underlines, markers: detail.provider === "perplexity" });
  return (
    <div className="whitespace-pre-line px-6 py-4 text-[14px] leading-6 text-foreground/90">
      {segments.map((s, i) => {
        // Perplexity [n] markers: superscript, not linked (stored citation order can differ from the provider's numbering).
        const content =
          s.marker !== null ? (
            <sup className="text-[11px] text-muted-foreground">{s.text}</sup>
          ) : s.brand ? (
            <mark className="rounded-sm bg-brand-highlight px-0.5 text-foreground">{s.text}</mark>
          ) : (
            s.text
          );
        return s.underline ? (
          <span key={i} className={UNDERLINE_CLASS[s.underline]}>
            {content}
          </span>
        ) : (
          <span key={i}>{content}</span>
        );
      })}
    </div>
  );
}

function Body({ detail }: { detail: AnswerDetail }) {
  if (detail.status === "failed" || detail.status === "interrupted") {
    return (
      <div className="flex flex-col gap-1.5 px-6 py-4 text-sm">
        <p className="inline-flex items-center gap-1.5 font-medium text-warning">
          <TriangleAlert className="size-4" aria-hidden="true" />
          Failed · {failureLabel(detail.status, detail.errorType)}
        </p>
        <p className="text-[12.5px] text-muted-foreground">
          {detail.retries > 0 ? `Retried ${plural(detail.retries, "time")}` : "Not retried"}
          {detail.finishedAt ? ` · ${dateTime(detail.finishedAt)}` : ""} · Run now asks again.
        </p>
      </div>
    );
  }
  if (detail.status !== "succeeded" || detail.plainText === null) {
    return <p className="px-6 py-4 text-sm text-muted-foreground">Waiting for the answer…</p>;
  }
  return (
    <>
      {detail.claims === null ? <p className="border-b px-6 py-3 text-[13px] text-muted-foreground">Claims are checked when the run finishes.</p> : <ClaimsSection detail={detail} claims={detail.claims} />}
      {detail.extractFailed ? <p className="border-b px-6 py-3 text-[13px] text-warning">Couldn&apos;t extract claims from this answer, so none were checked. Re-check claims to try again.</p> : null}
      {detail.mentionsBrand === false ? (
        <p className="border-b px-6 py-3 text-[13px] text-foreground/80">
          {detail.brand.name} isn&apos;t mentioned, so no claims were extracted
          {detail.competitorsNamed.length > 0 ? ` · Names ${detail.competitorsNamed.join(", ")}` : ""}
        </p>
      ) : null}
      <AnswerText detail={detail} text={detail.plainText} />
      {detail.citations.length > 0 ? (
        <section aria-labelledby="answer-sources" className="border-t px-6 pb-5 pt-3">
          <h3 id="answer-sources" className="mb-1 text-[13px] font-semibold">
            Sources cited · {detail.citations.length}
          </h3>
          <ul>
            {detail.citations.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 py-1.5">
                <SourceLink page={{ url: c.url, finalUrl: null }} className="min-w-0 font-mono text-[12.5px] font-normal" />
                <span className="shrink-0 text-[12px] text-muted-foreground">{SOURCE_TYPE_LABELS[c.sourceType]}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function Meta({ detail }: { detail: AnswerDetail }) {
  const warning = detail.status === "succeeded" ? (detail.errorType === "truncated" ? "Cut off at the token limit; its claims were still checked" : detail.errorType === "web_search_error" ? "Web search failed for this answer" : null) : null;
  return (
    <>
      <p className="flex flex-wrap gap-x-1.5 text-[12.5px] text-foreground/70">
        <span className="font-medium text-foreground">{detail.modelId}</span>
        <span aria-hidden="true">·</span>
        <span>{dateTime(detail.finishedAt ?? detail.createdAt)}</span>
        {detail.searches !== null && detail.status === "succeeded" ? (
          <>
            <span aria-hidden="true">·</span>
            <span>{plural(detail.searches, "web search", "web searches")}</span>
          </>
        ) : null}
      </p>
      {warning ? <p className="text-[12.5px] text-warning">{warning}</p> : null}
    </>
  );
}

export interface SheetModel {
  provider: Provider;
  answerId: string | null;
}

/**
 * The answer overlay: a sheet on the right over the table (it doesn't shrink it). Model switcher, prompt as
 * asked, problems first, then the text and its sources.
 */
export function AnswerSheet({ state, models, current, onSwitch, onClose }: { state: ApiState<AnswerDetail> & { retry: () => void }; models: readonly SheetModel[]; current: Provider; onSwitch: (answerId: string) => void; onClose: () => void }) {
  return (
    <ModalDialog labelledBy="answer-title" onClose={onClose} className="m-0 ml-auto h-dvh max-h-none w-[min(560px,100%)] overflow-y-auto rounded-none border-y-0 border-r-0 backdrop:bg-foreground/10">
      {(close) => (
        <>
          <header className="flex flex-col gap-2.5 border-b px-6 pb-3.5 pt-4">
            <div className="flex items-center justify-between gap-2">
              <div role="group" aria-label="Model" className="inline-flex gap-0.5 rounded-lg bg-muted p-0.5">
                {models.map((m) => (
                  <button
                    key={m.provider}
                    type="button"
                    aria-pressed={m.provider === current}
                    disabled={m.answerId === null}
                    onClick={() => {
                      if (m.answerId) onSwitch(m.answerId);
                    }}
                    className={cn(
                      "h-[26px] rounded-md px-2.5 text-[12.5px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40",
                      m.provider === current ? "bg-card text-foreground shadow-sm" : "text-foreground/70 hover:text-foreground",
                    )}
                  >
                    {PROVIDER_LABELS[m.provider]}
                  </button>
                ))}
              </div>
              <Button variant="ghost" size="icon" aria-label="Close answer" title="Close answer" onClick={close}>
                <X aria-hidden="true" />
              </Button>
            </div>
            {state.status === "ok" ? (
              <>
                <h2 id="answer-title" className="text-[17px] font-semibold leading-6">
                  {state.data.promptText}
                </h2>
                {state.data.promptEdited ? <p className="text-[12.5px] text-muted-foreground">Prompt edited since this run; this is the prompt as it was asked.</p> : null}
                <Meta detail={state.data} />
              </>
            ) : (
              <h2 id="answer-title" className="sr-only">
                Answer
              </h2>
            )}
          </header>
          {state.status === "loading" ? (
            <div aria-busy="true" aria-label="Loading answer" className="flex flex-col gap-2 px-6 py-4">
              {Array.from({ length: 8 }, (_, i) => (
                <Skeleton key={i} className="h-4 w-full" />
              ))}
            </div>
          ) : state.status === "error" ? (
            <div className="px-6 py-4">
              <ErrorCard message={state.message} onRetry={state.retry} />
            </div>
          ) : (
            <Body detail={state.data} />
          )}
        </>
      )}
    </ModalDialog>
  );
}
