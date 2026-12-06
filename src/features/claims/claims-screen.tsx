"use client";
import { RefreshCw } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { type ClaimsResponse, type QuoteView, type SourceView, claimsResponseSchema, snapshotResponseSchema } from "@/contract/claims";
import { CLAIM_CATEGORIES } from "@/domain/claims";
import { useProjectRun } from "@/features/project/run-context";
import { EmptyState } from "@/ui/empty-state";
import { ErrorCard } from "@/ui/error-card";
import { FilterChips } from "@/ui/filter-chips";
import { plural } from "@/ui/format";
import { CATEGORY_LABELS, PROVIDER_LABELS } from "@/ui/labels";
import { PreviousRunNote } from "@/ui/previous-run-note";
import { SnapshotDialog } from "@/ui/snapshot-dialog";
import { OUTCOME_ORDER, outcomeStatus } from "@/ui/status-map";
import { useApi } from "@/ui/use-api";
import { ClaimList } from "./claim-list";
import { ClaimPanel } from "./claim-panel";
import { NEEDS_UPDATE_ON } from "@/ui/links";
import { FILTER_PARAMS, filterGroups, parseFilters, sections, selectedGroup } from "./filters";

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

function Footer({ run, brandName }: { run: NonNullable<ClaimsResponse["run"]>; brandName: string }) {
  return (
    <p className="text-[12px] text-muted-foreground">
      {plural(run.claimsRejected, "claim")} rejected (not in the answer or not about {brandName}) · {plural(run.quotesDropped, "quote")} dropped (couldn&apos;t be verified on the page)
    </p>
  );
}

export function ClaimsScreen({ projectId }: { projectId: string }) {
  const { activeRunId, resultsVersion, runNow, recheck, starting } = useProjectRun();
  const claims = useApi(`/api/projects/${projectId}/claims`, claimsResponseSchema, resultsVersion);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [snapshot, setSnapshot] = useState<SnapshotTarget | null>(null);
  const filters = parseFilters(params);

  const setParam = (key: string, value: string | null) => {
    const q = new URLSearchParams(params);
    if (value === null) q.delete(key);
    else q.set(key, value);
    const qs = q.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  const toggle = (key: string, value: string, current: string | null) => {
    setParam(key, current === value ? null : value);
  };

  if (claims.status === "loading") return <ClaimsSkeleton />;
  if (claims.status === "error") return <ErrorCard message={claims.message} onRetry={claims.retry} />;

  const { run, brand, providers, groups } = claims.data;
  const busy = activeRunId !== null || starting;
  if (!run) {
    return (
      <section className="rounded-[10px] border bg-card">
        <EmptyState
          title="Run your prompts to see which facts AI answers get right"
          description={activeRunId ? "The first run is in progress; claims appear here when it finishes." : undefined}
          action={
            activeRunId ? null : (
              <Button onClick={runNow} disabled={starting}>
                Run now
              </Button>
            )
          }
        />
      </section>
    );
  }

  const visible = sections(filterGroups(groups, filters));
  const selected = selectedGroup(
    visible.flatMap((s) => s.groups),
    filters.claim,
  );
  const outcomeChips = OUTCOME_ORDER.filter((status) => status !== "check_failed" || groups.some((g) => g.status === status)).map((status) => ({
    id: status,
    label: outcomeStatus[status].label,
    count: groups.filter((g) => g.status === status).length,
    pressed: filters.outcome === status,
  }));
  const needsUpdateCount = groups.filter((g) => g.needsUpdate).length;
  const modelChips = providers.map(({ provider }) => ({
    id: provider,
    label: PROVIDER_LABELS[provider],
    count: groups.filter((g) => (g.mentions.byProvider[provider] ?? 0) > 0).length,
    pressed: filters.model === provider,
  }));
  const categories = CLAIM_CATEGORIES.filter((c) => groups.some((g) => g.category === c));

  return (
    <>
      {activeRunId ? <PreviousRunNote projectId={projectId} run={run} /> : null}
      {run.groupingFailed ? (
        <p role="status" className="rounded-[10px] bg-warning-bg px-4 py-3 text-sm text-warning">
          Claims couldn&apos;t be grouped this run, so each claim is shown on its own. Re-check claims to try again.
        </p>
      ) : null}

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <FilterChips
            label="Filter by outcome"
            chips={outcomeChips}
            onToggle={(id) => {
              toggle(FILTER_PARAMS.outcome, id, filters.outcome);
            }}
          />
          <FilterChips
            label="Needs update"
            chips={[{ id: NEEDS_UPDATE_ON, label: "Needs update", count: needsUpdateCount, pressed: filters.needsUpdate }]}
            onToggle={(id) => {
              toggle(FILTER_PARAMS.needsUpdate, id, filters.needsUpdate ? NEEDS_UPDATE_ON : null);
            }}
          />
          {modelChips.length > 1 ? (
            <FilterChips
              label="Filter by model"
              chips={modelChips}
              onToggle={(id) => {
                toggle(FILTER_PARAMS.model, id, filters.model);
              }}
            />
          ) : null}
          <label className="inline-flex items-center gap-2 text-[13px] text-muted-foreground">
            <span className="sr-only">Category</span>
            <select
              value={filters.category ?? ""}
              onChange={(e) => {
                setParam(FILTER_PARAMS.category, e.target.value === "" ? null : e.target.value);
              }}
              className="h-7 rounded-md border bg-card px-2 text-[13px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex max-w-xs flex-col items-end gap-1 text-right">
          <Button variant="outline" size="sm" onClick={recheck} disabled={busy}>
            <RefreshCw aria-hidden="true" />
            Re-check claims
          </Button>
          <p className="text-[12px] text-muted-foreground">Uses stored answers, re-reads the site. To see whether AI answers changed, use Run now.</p>
        </div>
      </div>

      {groups.length === 0 ? (
        <section className="rounded-[10px] border bg-card">
          <EmptyState title="No claims checked yet" description={`No answer in this run stated a checkable fact about ${brand.name}.`} />
        </section>
      ) : (
        <div className="grid min-h-[480px] grid-cols-[400px_1fr] items-start rounded-[10px] border bg-card">
          <div className="max-h-[calc(100vh-220px)] overflow-y-auto border-r">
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
          ) : null}
        </div>
      )}

      <Footer run={run} brandName={brand.name} />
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
