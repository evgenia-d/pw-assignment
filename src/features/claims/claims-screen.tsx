"use client";
import { ChevronDown } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { type ClaimsResponse, type QuoteView, type SourceView, claimsResponseSchema, snapshotResponseSchema } from "@/contract/claims";
import { CLAIM_CATEGORIES } from "@/domain/claims";
import { NoRunState } from "@/features/project-shell/no-run-state";
import { useProjectRun } from "@/features/project-shell/run-context";
import { EmptyState } from "@/ui/empty-state";
import { ErrorCard } from "@/ui/error-card";
import { plural } from "@/ui/format";
import { CATEGORY_LABELS, PROVIDER_LABELS } from "@/ui/labels";
import { PreviousRunNote } from "@/ui/previous-run-note";
import { SnapshotDialog } from "@/ui/snapshot-dialog";
import { OUTCOME_ORDER, needsUpdateStatus, outcomeStatus } from "@/ui/status-map";
import { useApi } from "@/ui/use-api";
import { ClaimList } from "./claim-list";
import { ClaimPanel } from "./claim-panel";
import { NEEDS_UPDATE_ON } from "@/ui/links";
import { FILTER_PARAMS, filterGroups, parseFilters, sections, selectedGroup, withFilter } from "./filters";

function ClaimsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading claims" className="grid grid-cols-[400px_1fr] gap-0 rounded-[10px] border bg-card">
      <div className="flex flex-col gap-3 border-r p-4">
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
      <div className="flex flex-col gap-3 p-6">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-6 w-2/3" />
        <Skeleton className="h-24 w-full" />
      </div>
    </div>
  );
}

interface SnapshotTarget {
  source: SourceView;
  quote: QuoteView;
}

/** Loads one snapshot while the dialog is open (mounted only then). */
function SnapshotLoader({ target, onClose }: { target: SnapshotTarget; onClose: () => void }) {
  const state = useApi(`/api/snapshots/${target.source.snapshotId}`, snapshotResponseSchema);
  return <SnapshotDialog page={target.source} quote={target.quote} state={state} onClose={onClose} />;
}

const RECHECK_HINT = "Checks the stored answers against the site again. Doesn't ask the AI models again: to see whether their answers changed, use Run now.";

/** What the checker threw away, beside Re-check: shows that nothing unverified reaches the screen. The why is in each title. */
function Discarded({ run, brandName }: { run: NonNullable<ClaimsResponse["run"]>; brandName: string }) {
  const rejected = `not in the answer or not about ${brandName}`;
  const dropped = "not found on the page";
  return (
    <p className="text-[12px] text-muted-foreground">
      <span title={`Rejected: ${rejected}`}>
        {plural(run.claimsRejected, "claim")} rejected<span className="sr-only"> ({rejected})</span>
      </span>
      {" · "}
      <span title={`Dropped: ${dropped}`}>
        {plural(run.quotesDropped, "quote")} dropped<span className="sr-only"> ({dropped})</span>
      </span>
    </p>
  );
}

interface FilterOption {
  id: string;
  label: string;
  count: number;
}

/** One filter as a native select: "All …" plus each value with its claim count (0 disabled unless chosen). */
function FilterSelect({ label, allLabel, value, options, onChange }: { label: string; allLabel: string; value: string | null; options: readonly FilterOption[]; onChange: (value: string | null) => void }) {
  return (
    <label className="relative inline-flex">
      <span className="sr-only">{label}</span>
      <select
        value={value ?? ""}
        onChange={(e) => {
          onChange(e.target.value === "" ? null : e.target.value);
        }}
        className={cn(
          "h-8 appearance-none rounded-md border bg-card pr-8 pl-2.5 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring",
          value === null ? "text-foreground" : "border-primary font-medium",
        )}
      >
        <option value="">{allLabel}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id} disabled={o.count === 0 && o.id !== value}>
            {o.label} ({o.count})
          </option>
        ))}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
    </label>
  );
}

/** Space left above the panel when the page scrolls back to it. */
const PANEL_GAP = 16;

/** The panel's box. Another claim chosen while the page is scrolled down the previous panel starts at its title. */
function PanelBox({ groupId, children }: { groupId: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // Before paint, so the new panel never shows mid-way for a frame.
  useLayoutEffect(() => {
    const top = ref.current?.getBoundingClientRect().top;
    if (top !== undefined && top < 0) window.scrollBy({ top: top - PANEL_GAP });
  }, [groupId]);
  return (
    <div ref={ref} className="min-w-0 rounded-[10px] border bg-card">
      {children}
    </div>
  );
}

export function ClaimsScreen({ projectId }: { projectId: string }) {
  const { activeRunId, runStatus, resultsVersion, recheck, starting } = useProjectRun();
  const claims = useApi(`/api/projects/${projectId}/claims`, claimsResponseSchema, resultsVersion);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [snapshot, setSnapshot] = useState<SnapshotTarget | null>(null);
  const filters = parseFilters(params);
  const needsUpdateHintId = useId();
  const recheckHintId = useId();

  const setParam = (key: Parameters<typeof withFilter>[1], value: string | null) => {
    const qs = withFilter(params, key, value).toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  if (claims.status === "loading") return <ClaimsSkeleton />;
  if (claims.status === "error") return <ErrorCard message={claims.message} onRetry={claims.retry} />;

  const { run, brand, providers, groups } = claims.data;
  const busy = activeRunId !== null || starting;
  if (!run) {
    return (
      <section className="rounded-[10px] border bg-card">
        <NoRunState title="Run your prompts to see which facts AI answers get right" waiting="The first run is in progress; claims appear here when it finishes." />
      </section>
    );
  }

  const visible = sections(filterGroups(groups, filters));
  const selected = selectedGroup(
    visible.flatMap((s) => s.groups),
    filters.claim,
  );
  // A value chosen in the URL keeps its option (count 0) even when this run has none, so the select never reads
  // "All …" over a filtered list.
  const outcomeOptions = OUTCOME_ORDER.filter((status) => status !== "check_failed" || status === filters.outcome || groups.some((g) => g.status === status)).map((status) => ({
    id: status,
    label: outcomeStatus[status].label,
    count: groups.filter((g) => g.status === status).length,
  }));
  const needsUpdateCount = groups.filter((g) => g.needsUpdate).length;
  const needsUpdateOff = needsUpdateCount === 0 && !filters.needsUpdate;
  const needsUpdateHint = `No two ${brand.domain} pages disagree`;
  const modelIds = providers.map((p) => p.provider);
  if (filters.model !== null && !modelIds.includes(filters.model)) modelIds.push(filters.model);
  const modelOptions = modelIds.map((provider) => ({
    id: provider,
    label: PROVIDER_LABELS[provider],
    count: groups.filter((g) => (g.mentions.byProvider[provider] ?? 0) > 0).length,
  }));
  const categoryOptions = CLAIM_CATEGORIES.filter((c) => c === filters.category || groups.some((g) => g.category === c)).map((c) => ({
    id: c,
    label: CATEGORY_LABELS[c],
    count: groups.filter((g) => g.category === c).length,
  }));

  return (
    <>
      {/* After the first poll: until then a Re-check would get the Run wording and its progress link. */}
      {activeRunId && runStatus ? <PreviousRunNote projectId={projectId} run={run} recheck={runStatus.run.trigger === "recheck"} progressLink /> : null}
      {run.groupingFailed ? (
        <p role="status" className="rounded-[10px] bg-warning-bg px-4 py-3 text-sm text-warning">
          Claims couldn&apos;t be grouped this run, so each claim is shown on its own. Re-check claims to try again.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <FilterSelect
            label="Outcome"
            allLabel="All outcomes"
            value={filters.outcome}
            options={outcomeOptions}
            onChange={(v) => {
              setParam(FILTER_PARAMS.outcome, v);
            }}
          />
          <FilterSelect
            label="Category"
            allLabel="All categories"
            value={filters.category}
            options={categoryOptions}
            onChange={(v) => {
              setParam(FILTER_PARAMS.category, v);
            }}
          />
          {modelOptions.length > 1 || filters.model !== null ? (
            <FilterSelect
              label="Model"
              allLabel="All models"
              value={filters.model}
              options={modelOptions}
              onChange={(v) => {
                setParam(FILTER_PARAMS.model, v);
              }}
            />
          ) : null}
          <button
            type="button"
            aria-pressed={filters.needsUpdate}
            // aria-disabled, not disabled: the button stays focusable so its reason can be read.
            aria-disabled={needsUpdateOff}
            aria-describedby={needsUpdateOff ? needsUpdateHintId : undefined}
            title={needsUpdateOff ? needsUpdateHint : undefined}
            onClick={() => {
              if (needsUpdateOff) return;
              setParam(FILTER_PARAMS.needsUpdate, filters.needsUpdate ? null : NEEDS_UPDATE_ON);
            }}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring aria-disabled:cursor-not-allowed aria-disabled:text-muted-foreground",
              filters.needsUpdate ? "border-primary bg-primary text-primary-foreground" : "bg-card text-foreground hover:bg-muted/60",
            )}
          >
            <needsUpdateStatus.icon className="size-3.5" aria-hidden="true" />
            {needsUpdateStatus.label}
            <span className={cn("tabular-nums", filters.needsUpdate ? "text-primary-foreground/80" : "text-muted-foreground")}>{needsUpdateCount}</span>
          </button>
          {needsUpdateOff ? (
            <span id={needsUpdateHintId} className="sr-only">
              {needsUpdateHint}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-2.5">
          <Discarded run={run} brandName={brand.name} />
          {/* The title sits on a wrapper: a disabled button shows no tooltip. */}
          <span title={RECHECK_HINT} className="inline-flex">
            <Button variant="outline" size="sm" className="h-8" onClick={recheck} disabled={busy} aria-describedby={recheckHintId}>
              Re-check claims
            </Button>
          </span>
          <span id={recheckHintId} className="sr-only">
            {RECHECK_HINT}
          </span>
        </div>
      </div>

      {groups.length === 0 ? (
        <section className="rounded-[10px] border bg-card">
          <EmptyState title="No claims checked yet" description={`No answer in this run stated a checkable fact about ${brand.name}.`} />
        </section>
      ) : (
        <div className="grid grid-cols-[400px_minmax(0,1fr)] items-start gap-4">
          {/* Its own scroll box: the sticky group headers stay inside the rounded corners and the border always closes. */}
          <div className="sticky top-4 max-h-[calc(100vh-2rem)] overflow-y-auto rounded-[10px] border bg-card">
            {visible.length === 0 ? (
              <EmptyState
                title="No claims match these filters"
                action={
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      router.replace(pathname, { scroll: false });
                    }}
                  >
                    Clear filters
                  </Button>
                }
              />
            ) : (
              <ClaimList
                sections={visible}
                selectedId={selected?.id ?? null}
                onSelect={(id) => {
                  setParam(FILTER_PARAMS.claim, id);
                }}
              />
            )}
          </div>
          {selected ? (
            <PanelBox groupId={selected.id}>
              <ClaimPanel
                group={selected}
                providers={providers.map((p) => p.provider)}
                brandDomain={brand.domain}
                onSnapshot={(source, quote) => {
                  setSnapshot({ source, quote });
                }}
                onRecheck={recheck}
                recheckDisabled={busy}
              />
            </PanelBox>
          ) : null}
          {/* Focus stays on the list row, so screen readers hear which claim the panel now shows. */}
          <p role="status" className="sr-only">
            {selected ? `Showing: ${selected.canonicalText}` : ""}
          </p>
        </div>
      )}

      {snapshot ? (
        <SnapshotLoader
          key={`${snapshot.source.snapshotId}:${snapshot.quote.id}`}
          target={snapshot}
          onClose={() => {
            setSnapshot(null);
          }}
        />
      ) : null}
    </>
  );
}
