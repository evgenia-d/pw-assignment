"use client";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { ClaimGroupView, ClaimMention, QuoteView, SourceView } from "@/contract/claims";
import { UNAVAILABLE_REASON_LABELS } from "@/domain/evidence";
import type { Provider } from "@/domain/runs";
import { cn } from "@/lib/utils";
import { pageStatement } from "@/domain/comparison";
import { ComparisonBlock } from "@/ui/comparison-block";
import { FilterChips } from "@/ui/filter-chips";
import { hostOf, plural } from "@/ui/format";
import { CATEGORY_LABELS, PROVIDER_LABELS } from "@/ui/labels";
import { OutcomeBadge } from "@/ui/outcome-badge";
import { QuoteBlock } from "@/ui/quote-block";
import { SourceLink } from "@/ui/source-link";
import { VerdictLabel } from "@/ui/verdict-label";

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
  if (s.truncated) notes.push("Only the first 40,000 characters were checked");
  return notes;
}

function SourceRow({ source, group, brandDomain, onSnapshot, showValue = false }: { source: SourceView; group: ClaimGroupView; brandDomain: string; onSnapshot: OpenSnapshot; showValue?: boolean }) {
  const quotes = verdictQuotes(source);
  const notes = sourceNotes(source, group, brandDomain);
  return (
    <li className="flex flex-col gap-2 border-t py-3 first:border-t-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
        <VerdictLabel verdict={source.verdict ?? "unavailable"} />
        <SourceLink page={source} quote={quotes[0]?.text} className="min-w-0 max-w-full" />
        {showValue && source.sourceValue ? <span className="font-medium">says {source.sourceValue}</span> : null}
      </div>
      {notes.length > 0 ? <p className="text-[12px] text-muted-foreground">{notes.join(" · ")}</p> : null}
      {quotes.map((q) => (
        <QuoteBlock
          key={q.id}
          text={q.text}
          onSnapshot={() => {
            onSnapshot(source, q);
          }}
        />
      ))}
      {source.rationale ? <p className="text-[12px] text-muted-foreground">{source.rationale}</p> : null}
    </li>
  );
}

function SourceList({ title, sources, ...rest }: { title: string; sources: readonly SourceView[]; group: ClaimGroupView; brandDomain: string; onSnapshot: OpenSnapshot; showValue?: boolean }) {
  if (sources.length === 0) return null;
  return (
    <section className="flex flex-col gap-1 border-t pt-4">
      <h3 className="text-[13px] font-medium text-muted-foreground">
        {title} · {sources.length}
      </h3>
      <ul>
        {sources.map((s) => (
          <SourceRow key={s.id} source={s} {...rest} />
        ))}
      </ul>
    </section>
  );
}

function MentionItem({ mention }: { mention: ClaimMention }) {
  return (
    <li className="flex flex-col gap-1 border-t py-3 first:border-t-0">
      <p className="text-sm leading-relaxed">{mention.sentence}</p>
      <p className="flex flex-wrap items-center gap-x-1.5 text-[12px] text-muted-foreground">
        <span>{PROVIDER_LABELS[mention.provider]}</span>
        <span aria-hidden="true">·</span>
        <span className="min-w-0 truncate">{mention.promptText}</span>
        {mention.cites.map((c) => (
          <span key={c.url} className="inline-flex items-center gap-1">
            <span aria-hidden="true">·</span> cites <SourceLink page={{ url: c.url, finalUrl: null }} label={hostOf(c.url)} />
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
    <section className="flex flex-col gap-2 border-t pt-4">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            setOpen((o) => !o);
          }}
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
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
      {top.citedByCount} of {group.mentions.total} cite <SourceLink page={top} label={hostOf(top.url)} />
    </span>
  );
}

/** The one line a Confirmed, Inconclusive or Couldn't-check claim gets instead of a comparison. */
function summaryLine(group: ClaimGroupView, brandDomain: string): string | null {
  if (group.status === "confirmed") return group.thirdPartyOnly ? `${brandDomain} doesn't mention this. If it matters, state it on your own site.` : `${brandDomain} states this.`;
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
  const disagree = pick(group.pagesDisagree);
  const primaryIds = new Set(group.needsUpdate ? group.pagesDisagree : group.decidedBy);
  const others = group.sources.filter((s) => !primaryIds.has(s.id));
  const first = decided[0];
  const firstSays = first && group.status !== "check_failed" ? pageStatement(first, group.status) : null;
  const line = summaryLine(group, brandDomain);
  const shared = { group, brandDomain, onSnapshot };

  return (
    <article aria-labelledby="claim-title" className="flex flex-col gap-5 p-6">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
          <OutcomeBadge status={group.status} />
          <span>{CATEGORY_LABELS[group.category]}</span>
          {group.thirdPartyOnly ? <span className="rounded bg-muted px-1.5 py-px text-foreground/70">Third-party only</span> : null}
        </div>
        <h2 id="claim-title" className="text-lg font-semibold leading-snug">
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
        <section className="flex flex-col gap-2 rounded-[10px] bg-warning-bg px-4 py-3">
          <h3 className="text-sm font-semibold text-warning">Your pages disagree</h3>
          <p className="text-sm">
            AI answers say <span className="font-medium">{group.aiStatement}</span>
          </p>
          <ul>
            {disagree.map((s) => (
              <SourceRow key={s.id} source={s} showValue {...shared} />
            ))}
          </ul>
        </section>
      ) : group.status === "conflicting" && first && firstSays !== null ? (
        <ComparisonBlock ai={group.aiStatement} page={firstSays} pageName={hostOf(first.url)} aiNote={<CitedNote group={group} />} />
      ) : null}

      {group.status === "check_failed" ? null : (
        <>
          {group.needsUpdate ? null : <SourceList title="Decided by" sources={decided} {...shared} />}
          <SourceList title={group.status === "inconclusive" ? "Sources checked" : "Other sources"} sources={others} {...shared} />
        </>
      )}

      <WhatModelsSaid key={group.id} group={group} providers={providers} />
    </article>
  );
}
