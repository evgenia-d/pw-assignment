"use client";
import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import type { ClaimGroupView, ClaimMention, QuoteView, SourceView } from "@/contract/claims";
import { UNAVAILABLE_REASON_LABELS } from "@/domain/evidence";
import type { Provider } from "@/domain/runs";
import { cn } from "@/lib/utils";
import { pageStatement } from "@/domain/comparison";
import { disagreeSides } from "@/domain/verdicts";
import { ComparisonBlock } from "@/ui/comparison-block";
import { FilterChips } from "@/ui/filter-chips";
import { citeLabels, hostOf, plural } from "@/ui/format";
import { withoutBullet } from "@/domain/plain-text";
import { CATEGORY_LABELS, PROVIDER_LABELS } from "@/ui/labels";
import { OutcomeBadge } from "@/ui/outcome-badge";
import { QuoteBlock } from "@/ui/quote-block";
import { SourceLink } from "@/ui/source-link";
import { VerdictLabel } from "@/ui/verdict-label";
import { groupQuietRows, orderRows } from "./source-rows";

export type OpenSnapshot = (source: SourceView, quote: QuoteView) => void;

/** Mentions shown before "Show N more". */
const FIRST_MENTIONS = 3;

/** Quotes that carry the verdict: supports/contradicts (a Mixed page shows both); "related" ones are context. */
const verdictQuotes = (s: SourceView) => s.quotes.filter((q) => q.label !== "related");

function sourceNotes(s: SourceView, group: ClaimGroupView, brandDomain: string): string[] {
  const notes: string[] = [];
  if (s.tier === "third_party") notes.push(group.thirdPartyDisagreeing.includes(s.id) ? `Third-party, disagrees with ${brandDomain}` : "Third-party");
  if (s.citedByCount > 0) notes.push(`cited by ${plural(s.citedByCount, "answer")}`);
  if (s.verdict === null) notes.push(`${s.unavailableReason ? UNAVAILABLE_REASON_LABELS[s.unavailableReason] : "couldn't read the page"}, not read`);
  if (s.checkedChars !== null && group.status !== "check_failed") notes.push(`Only the first ${s.checkedChars.toLocaleString("en-US")} characters were checked`);
  return notes;
}

/** Section heading of the panel ("DECIDED BY · 1"). */
const SECTION_HEADING = "text-[12px] font-medium uppercase tracking-[.04em] text-muted-foreground";
/** Page URLs in the panel, as on the canvas. */
const URL_TEXT = "font-mono text-[12.5px] font-normal";
/** A row: verdict on the left, page and details on the right. */
const ROW = "grid grid-cols-[150px_minmax(0,1fr)] gap-3 border-t border-muted py-2.5 text-[13px] first:border-t-0";

function SourceRow({ source, group, brandDomain, onSnapshot, showValue = false, deciding = false }: { source: SourceView; group: ClaimGroupView; brandDomain: string; onSnapshot: OpenSnapshot; showValue?: boolean; deciding?: boolean }) {
  const quotes = verdictQuotes(source);
  const notes = sourceNotes(source, group, brandDomain);
  const verdict = source.verdict ?? "unavailable";
  const quoteList = quotes.map((q) => (
    <QuoteBlock
      key={q.id}
      text={q.text}
      tone={deciding ? (q.label === "contradicts" ? "contradicts" : "supports") : undefined}
      labelled={source.verdict === "mixed"}
      onSnapshot={() => {
        onSnapshot(source, q);
      }}
    />
  ));
  const rationale = source.rationale ? <p className="text-[12px] text-muted-foreground">{source.rationale}</p> : null;
  if (deciding) {
    // "Decided by": the page first, its verdict on the right, the deciding quote tinted below (canvas Claims2).
    return (
      <li className="flex flex-col gap-2.5 border-t border-muted py-2.5 text-[13px] first:border-t-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex min-w-0 flex-wrap items-center gap-x-2">
            <SourceLink page={source} quote={quotes[0]?.text} className={cn("max-w-full", URL_TEXT)} />
            {showValue && source.sourceValue ? <span className="font-medium">says {source.sourceValue}</span> : null}
          </span>
          <VerdictLabel verdict={verdict} />
        </div>
        {notes.length > 0 ? <p className="text-[12px] text-muted-foreground">{notes.join(" · ")}</p> : null}
        {quoteList}
        {rationale}
      </li>
    );
  }
  return (
    <li className={ROW}>
      <VerdictLabel verdict={verdict} />
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <SourceLink page={source} quote={quotes[0]?.text} className={cn("max-w-full", URL_TEXT)} />
          {showValue && source.sourceValue ? <span className="font-medium">says {source.sourceValue}</span> : null}
        </div>
        {notes.length > 0 ? <p className="text-[12px] text-muted-foreground">{notes.join(" · ")}</p> : null}
        {quoteList}
        {rationale}
      </div>
    </li>
  );
}

/** Several pages with the same verdict and notes and nothing else to show, as one row that lists them on demand. */
function FoldedRow({ sources, notes }: { sources: readonly SourceView[]; notes: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const first = sources[0];
  if (!first) return null;
  return (
    <li className={ROW}>
      <VerdictLabel verdict={first.verdict ?? "unavailable"} />
      <div className="flex min-w-0 flex-col gap-1.5">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => {
            setOpen((o) => !o);
          }}
          className="inline-flex items-center gap-1 self-start text-[13px] font-medium outline-none hover:text-foreground/70 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronDown className={cn("size-3.5 transition-transform", !open && "-rotate-90")} aria-hidden="true" />
          {plural(sources.length, "page")}
        </button>
        {notes ? <p className="text-[12px] text-muted-foreground">{notes}</p> : null}
        <ul id={id} hidden={!open} className="flex flex-col gap-1">
          {sources.map((s) => (
            <li key={s.id}>
              <SourceLink page={s} className={cn("max-w-full", URL_TEXT)} />
            </li>
          ))}
        </ul>
      </div>
    </li>
  );
}

function SourceList({ title, sources, ...rest }: { title: string; sources: readonly SourceView[]; group: ClaimGroupView; brandDomain: string; onSnapshot: OpenSnapshot; showValue?: boolean; deciding?: boolean }) {
  if (sources.length === 0) return null;
  const notesOf = (s: SourceView) => sourceNotes(s, rest.group, rest.brandDomain).join(" · ");
  // A row with no quote and no rationale prints only its verdict, URL and notes; those that match fold together.
  // Rows then go by verdict (orderRows); "Decided by" never folds, and its order is the deciding order.
  const quietKey = (s: SourceView) => (!rest.deciding && verdictQuotes(s).length === 0 && !s.rationale ? `${s.verdict ?? "unavailable"}|${notesOf(s)}` : null);
  const grouped = groupQuietRows(sources, quietKey);
  const rows = rest.deciding ? grouped : orderRows(grouped, (s) => s.verdict);
  return (
    <section className="flex flex-col gap-1 border-t border-muted pt-4">
      <h3 className={SECTION_HEADING}>
        {title} · {sources.length}
      </h3>
      <ul>
        {rows.map((row) =>
          row.kind === "one" ? <SourceRow key={row.source.id} source={row.source} {...rest} /> : <FoldedRow key={`${rest.group.id}:${row.key}`} sources={row.sources} notes={row.sources[0] ? notesOf(row.sources[0]) : ""} />,
        )}
      </ul>
    </section>
  );
}

function MentionItem({ mention }: { mention: ClaimMention }) {
  const labels = citeLabels(mention.cites.map((c) => c.url));
  return (
    <li className="flex flex-col gap-1 border-t border-muted py-2.5 first:border-t-0">
      <p className="text-sm leading-relaxed">{withoutBullet(mention.sentence)}</p>
      <p className="flex flex-wrap items-center gap-x-1.5 text-[12px] text-muted-foreground">
        <span className="font-medium text-foreground/80">{PROVIDER_LABELS[mention.provider]}</span>
        <span aria-hidden="true">·</span>
        <span className="min-w-0 truncate">“{mention.promptText}”</span>
        {mention.cites.map((c, i) => (
          <span key={c.url} className="inline-flex items-center gap-1">
            <span aria-hidden="true">·</span> cites <SourceLink page={{ url: c.url, finalUrl: null }} label={labels[i]} />
          </span>
        ))}
      </p>
    </li>
  );
}

/** "What the models said · N": model chips (0 disabled), each mention's sentence, 3 then "Show N more". */
function WhatModelsSaid({ group, providers }: { group: ClaimGroupView; providers: readonly Provider[] }) {
  const [open, setOpen] = useState(group.status !== "confirmed");
  const [model, setModel] = useState<string>("all");
  const [showAll, setShowAll] = useState(false);
  const shown = group.claimMentions.filter((m) => model === "all" || m.provider === model);
  const visible = showAll ? shown : shown.slice(0, FIRST_MENTIONS);
  const chips = [
    { id: "all", label: "All", count: group.claimMentions.length, pressed: model === "all" },
    ...providers.map((p) => ({
      id: p,
      label: PROVIDER_LABELS[p],
      count: group.claimMentions.filter((m) => m.provider === p).length,
      pressed: model === p,
    })),
  ];
  return (
    <section className="flex flex-col gap-2.5 border-t border-muted pt-4">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            setOpen((o) => !o);
          }}
          className={cn("inline-flex items-center gap-1.5 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring", SECTION_HEADING)}
        >
          <ChevronDown className={cn("size-4 transition-transform", !open && "-rotate-90")} aria-hidden="true" />
          What the models said · {group.claimMentions.length}
        </button>
      </h3>
      {open ? (
        <>
          <FilterChips
            label="Filter by model"
            chips={chips}
            onToggle={(id) => {
              setModel(id === model ? "all" : id);
              setShowAll(false);
            }}
          />
          <ul>
            {visible.map((m) => (
              <MentionItem key={m.answerId} mention={m} />
            ))}
          </ul>
          {shown.length > visible.length ? (
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              onClick={() => {
                setShowAll(true);
              }}
            >
              Show {shown.length - visible.length} more
            </Button>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

/** Which site the answers that state the claim cite most: "2 of 5 cite reviews.example ↗". */
function CitedNote({ group }: { group: ClaimGroupView }) {
  const top = group.sources.filter((s) => s.tier === "third_party" && s.citedByCount > 0).sort((a, b) => b.citedByCount - a.citedByCount)[0];
  if (!top) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {top.citedByCount} of {group.mentions.total} cite <SourceLink page={top} label={hostOf(top.url)} className={URL_TEXT} />
    </span>
  );
}

/** The one line a Confirmed, Inconclusive or Couldn't-check claim gets instead of a comparison. */
function summaryLine(group: ClaimGroupView, brandDomain: string): string | null {
  // "Doesn't mention" only when at least one own page was read; otherwise it is unknown, not silent.
  const ownRead = group.sources.some((s) => s.tier === "own" && s.verdict !== null);
  if (group.status === "confirmed" && group.thirdPartyOnly) {
    return ownRead ? `${brandDomain} doesn't mention this. If it matters, state it on your own site.` : `No ${brandDomain} page could be read; third-party pages state this.`;
  }
  if (group.status === "confirmed") return `${brandDomain} states this.`;
  if (group.status === "inconclusive" && group.sourcesDisagree) return `${ownRead ? `${brandDomain} doesn't mention this` : `No ${brandDomain} page could be read`}, and third-party pages disagree.`;
  if (group.status === "inconclusive") return group.sources.some((s) => s.verdict !== null) ? "No checked page states this." : "No checked page could be read.";
  return null;
}

/** The detail of one claim group (SPEC "Claims" panel, top to bottom). */
export function ClaimPanel({ group, providers, brandDomain, onSnapshot, onRecheck, recheckDisabled }: {
  group: ClaimGroupView;
  /** Models that answered in the run (the mention chips; one with no mention here is disabled). */
  providers: readonly Provider[];
  brandDomain: string;
  onSnapshot: OpenSnapshot;
  onRecheck: () => void;
  recheckDisabled: boolean;
}) {
  const byId = new Map(group.sources.map((s) => [s.id, s]));
  const pick = (ids: readonly string[]) => ids.flatMap((id) => byId.get(id) ?? []);
  const decided = pick(group.decidedBy);
  const sides = disagreeSides(pick(group.pagesDisagree));
  const primaryIds = new Set(group.needsUpdate ? group.pagesDisagree : group.decidedBy);
  const others = group.sources.filter((s) => !primaryIds.has(s.id));
  const first = decided[0];
  const firstSays = first && group.status !== "check_failed" ? pageStatement(first, group.status) : null;
  const line = summaryLine(group, brandDomain);
  const shared = { group, brandDomain, onSnapshot };

  return (
    <article aria-labelledby="claim-title" className="flex flex-col gap-5 px-7 py-5">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
          <OutcomeBadge status={group.status} />
          <span>{CATEGORY_LABELS[group.category]}</span>
          {group.thirdPartyOnly ? <span className="rounded bg-muted px-1.5 py-px text-foreground/70">Third-party only</span> : null}
        </div>
        <h2 id="claim-title" className="text-xl font-semibold leading-7 tracking-tight">
          {group.canonicalText}
        </h2>
        {line ? <p className="text-sm text-foreground/75">{line}</p> : null}
      </header>

      {group.status === "check_failed" ? (
        <div className="flex flex-col items-start gap-2 text-sm">
          <p>{group.checkError}.</p>
          <Button variant="outline" size="sm" onClick={onRecheck} disabled={recheckDisabled}>
            Re-check claims to try again
          </Button>
        </div>
      ) : group.needsUpdate ? (
        <section className="flex flex-col gap-3 rounded-[10px] bg-warning-bg px-5 py-4">
          <h3 className="text-sm font-semibold text-warning">Your pages disagree</h3>
          <p className="text-sm">
            AI answers say <span className="font-medium">{group.aiStatement}</span>
          </p>
          <p className="text-[12px] text-foreground/70">Nothing tells us which page is right: update the one that&apos;s out of date.</p>
          {[
            { title: "Agree with the AI answers", pages: sides.agree },
            { title: "Disagree", pages: sides.disagree },
          ].map((side) => (
            <div key={side.title} className="flex flex-col gap-1 border-t border-warning/15 pt-3">
              <h4 className={SECTION_HEADING}>
                {side.title} · {side.pages.length}
              </h4>
              <ul>
                {side.pages.map((s) => (
                  <SourceRow key={s.id} source={s} showValue {...shared} />
                ))}
              </ul>
            </div>
          ))}
        </section>
      ) : group.status === "conflicting" && first && firstSays !== null ? (
        <ComparisonBlock
          ai={group.aiStatement}
          page={firstSays}
          pageName={hostOf(first.url)}
          aiNote={<CitedNote group={group} />}
          pageLink={<SourceLink page={first} quote={verdictQuotes(first)[0]?.text} className={URL_TEXT} />}
        />
      ) : null}

      {group.status === "check_failed" ? null : (
        <>
          {group.needsUpdate ? null : <SourceList title="Decided by" sources={decided} deciding {...shared} />}
          <SourceList title={group.status === "inconclusive" ? "Sources checked" : "Other sources"} sources={others} {...shared} />
        </>
      )}

      <WhatModelsSaid key={group.id} group={group} providers={providers} />
    </article>
  );
}
