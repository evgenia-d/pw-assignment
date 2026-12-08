import { CircleMinus, Plus } from "lucide-react";
import Link from "next/link";
import { promptsHref } from "@/ui/links";
import { Button } from "@/components/ui/button";
import type { OverviewResponse } from "@/contract/overview";
import { type Share, type VisibilityMode, formatShare, sharePercent } from "@/domain/visibility";
import { cn } from "@/lib/utils";
import { plural } from "@/ui/format";
import { PROVIDER_LABELS } from "@/ui/labels";
import { InfoNote } from "@/ui/info-note";
import { visibilityHeadline } from "./headline";

type Visibility = NonNullable<OverviewResponse["visibility"]>;

interface Props {
  projectId: string;
  visibility: Visibility;
  mode: VisibilityMode;
  onModeChange: (mode: VisibilityMode) => void;
}

const GRID = "grid grid-cols-[minmax(180px,1.3fr)_repeat(var(--cols),minmax(0,1fr))] gap-5";

function ShareCell({ share, main, isBrand }: { share: Share; main: boolean; isBrand: boolean }) {
  const pct = sharePercent(share);
  return (
    <span role="cell" aria-label={formatShare(share)} className="flex flex-col gap-1.5 tabular-nums">
      <span className="flex items-baseline gap-1.5" aria-hidden="true">
        <span className={main ? "text-lg font-semibold" : "text-[15px] font-medium"}>{pct === null ? "—" : `${pct}%`}</span>
        {pct === null ? null : (
          <span className="text-xs text-muted-foreground">
            {share.mentioned}/{share.total}
          </span>
        )}
      </span>
      <span className="block h-1 rounded-sm bg-muted" aria-hidden="true">
        <span className={cn("block h-1 rounded-sm", isBrand ? "bg-brand-bar" : "bg-competitor-bar")} style={{ width: `${pct ?? 0}%` }} />
      </span>
    </span>
  );
}

function ModeToggle({ mode, onChange }: { mode: VisibilityMode; onChange: (m: VisibilityMode) => void }) {
  const options: { id: VisibilityMode; label: string }[] = [
    { id: "all", label: "All prompts" },
    { id: "unprompted", label: "Prompts that don't name the brand" },
  ];
  return (
    <div role="group" aria-label="Which prompts to count" className="inline-flex gap-0.5 rounded-lg bg-muted p-0.5">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={mode === o.id}
          onClick={() => {
            onChange(o.id);
          }}
          className={cn(
            "h-7 rounded-md px-3 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
            mode === o.id ? "bg-card text-foreground shadow-sm" : "text-foreground/70 hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function VisibilitySection({ projectId, visibility, mode, onModeChange }: Props) {
  const set = visibility.sets[mode];
  const names = new Map(visibility.entities.map((e) => [e.id, e.name]));
  const brandName = names.get(visibility.brandId) ?? "Your brand";
  const hasCompetitors = visibility.entities.some((e) => e.kind === "competitor");
  const { named, total } = visibility.promptsNamingBrand;
  const brandCounted = (set.rows.find((r) => r.entityId === visibility.brandId)?.allModels.total ?? 0) > 0;

  return (
    <section aria-labelledby="vis-h" className="rounded-[10px] border bg-card">
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pb-3.5 pt-[18px]">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h2 id="vis-h" className="text-[15px] font-semibold">
            Visibility
          </h2>
          <InfoNote>{visibilityHeadline(set, names, visibility.brandId, mode)}</InfoNote>
        </div>
        <ModeToggle mode={mode} onChange={onModeChange} />
      </div>

      <div className="overflow-x-auto">
        <div role="table" aria-label="Visibility by brand and model" className="min-w-[760px]" style={{ ["--cols" as string]: visibility.providers.length + 1 }}>
          <div role="row" className={cn(GRID, "border-y border-muted px-5 py-2 text-xs text-muted-foreground")}>
            <span role="columnheader">Brand</span>
            <span role="columnheader" className="font-medium text-foreground">
              All models
            </span>
            {visibility.providers.map((p) => (
              <span role="columnheader" key={p.provider}>
                {PROVIDER_LABELS[p.provider]} <span className="font-mono text-[11px]">{p.modelId}</span>
              </span>
            ))}
          </div>
          {set.rows.map((row) => {
            const isBrand = row.entityId === visibility.brandId;
            return (
              <div role="row" key={row.entityId} className={cn(GRID, "items-center border-b border-muted px-5 py-3")}>
                <span role="rowheader" className={cn("flex items-center gap-2", isBrand ? "font-semibold" : "font-medium")}>
                  {names.get(row.entityId)}
                  {isBrand ? <span className="rounded-full border bg-muted px-[7px] py-px text-[11px] font-medium text-foreground/80">Your brand</span> : null}
                </span>
                <ShareCell share={row.allModels} main isBrand={isBrand} />
                {row.byProvider.map((c) => (
                  <ShareCell key={c.provider} share={c.share} main={false} isBrand={isBrand} />
                ))}
              </div>
            );
          })}
        </div>
      </div>

      {brandCounted ? (
      <p className="flex flex-wrap items-center gap-2 border-b border-muted px-5 py-3 text-[13.5px]">
        <CircleMinus className="size-[15px] text-foreground/70" aria-hidden="true" />
        {set.brandMissing === 0 ? (
          `${brandName} is mentioned in every answer${mode === "unprompted" ? " to prompts that don't name it" : ""}.`
        ) : (
          <>
            {brandName} is missing from {plural(set.brandMissing, "answer")}
            {mode === "unprompted" ? " to prompts that don't name it" : ""}.
            {/* The Prompts filter lists every prompt; in the unprompted view it wouldn't match the count. */}
            {mode === "unprompted" ? null : (
              <Link href={promptsHref(projectId, "not_mentioned")} className="font-medium underline decoration-ring underline-offset-[3px]">
                See which prompts
              </Link>
            )}
          </>
        )}
      </p>
      ) : null}

      {!hasCompetitors ? (
        <p className="flex flex-wrap items-center gap-2.5 px-5 py-3.5 text-[13px] text-foreground/70">
          Add competitors to see how {brandName} compares.
          <Button variant="outline" size="sm" asChild>
            <Link href={`/projects/${projectId}/settings`}>
              <Plus aria-hidden="true" />
              Add competitors
            </Link>
          </Button>
        </p>
      ) : mode === "unprompted" ? (
        <p className="px-5 py-3 text-[12.5px] text-muted-foreground">Counts only prompts that don&apos;t name that brand, so each brand has its own total.</p>
      ) : named > 0 ? (
        <p className="px-5 py-3 text-[12.5px] text-muted-foreground">
          {named} of {total} prompts name {brandName}, which lifts its share. Switch to &ldquo;Prompts that don&apos;t name the brand&rdquo; for a fair comparison.
        </p>
      ) : null}
    </section>
  );
}
