import { CircleX, LoaderCircle, Play, Settings } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { ProjectHeader as HeaderData } from "@/contract/project";
import type { RunStatusResponse } from "@/contract/run";
import { cn } from "@/lib/utils";
import { failedRunText, shortDate, timeAgo } from "./format";
import { STAGE_LABELS } from "./labels";
import { promptsHref } from "./links";

export type ProjectTab = "overview" | "prompts" | "claims" | "settings";

interface Props {
  header: HeaderData;
  tab: ProjectTab;
  /** Set while a run is active: its latest polled status (null until the first poll answers). */
  running: { status: RunStatusResponse | null } | null;
  starting: boolean;
  onRunNow: () => void;
  now: number;
}

/** Stage text and bar fill: answers count up ("Asking models · 14/24"); later stages show the stage only. */
function progress(status: RunStatusResponse | null): { label: string; fraction: number | null } {
  if (!status || status.run.status === "queued" || !status.run.stage) return { label: "Starting", fraction: null };
  const { stage } = status.run;
  if (stage !== "answers") return { label: STAGE_LABELS[stage], fraction: null };
  const { total, byStatus } = status.answers;
  const done = byStatus.succeeded + byStatus.failed + byStatus.interrupted;
  return { label: `${STAGE_LABELS.answers} · ${done}/${total}`, fraction: total === 0 ? 0 : done / total };
}

function RunMeta({ header, now }: { header: HeaderData; now: number }) {
  const run = header.shownRun;
  if (!run) {
    // A first run that failed must say so, or the page looks as if nothing happened.
    return header.laterFailedRun ? (
      <span className="text-warning" suppressHydrationWarning>
        {failedRunText(header.laterFailedRun, now, false)}
      </span>
    ) : (
      <span>No runs yet</span>
    );
  }
  const failed = run.total - run.succeeded;
  return (
    <>
      <span suppressHydrationWarning>Last run {run.finishedAt ? timeAgo(run.finishedAt, now) : ""}</span>
      {run.recordedAt ? (
        <span className="rounded-full border bg-muted px-2 py-px text-xs font-medium text-foreground/80">Recorded run · {shortDate(run.recordedAt)}</span>
      ) : null}
      <span aria-hidden="true">·</span>
      <span>
        {run.succeeded}/{run.total} answers
      </span>
      {failed > 0 ? (
        <>
          <span aria-hidden="true">·</span>
          <Link href={promptsHref(header.id, "failed")} className="inline-flex items-center gap-1 text-outcome-conflicting underline decoration-outcome-conflicting/40 underline-offset-[3px]">
            <CircleX className="size-3.5" aria-hidden="true" />
            {failed} failed
          </Link>
        </>
      ) : null}
      {header.laterFailedRun ? (
        <>
          <span aria-hidden="true">·</span>
          <span className="text-warning" suppressHydrationWarning>
            {failedRunText(header.laterFailedRun, now, true)}
          </span>
        </>
      ) : null}
    </>
  );
}

export function ProjectHeader({ header, tab, running, starting, onRunNow, now }: Props) {
  const tabs: { id: ProjectTab; label: string; href: string; count?: number }[] = [
    { id: "overview", label: "Overview", href: `/projects/${header.id}` },
    { id: "prompts", label: "Prompts", href: `/projects/${header.id}/prompts`, count: header.promptCount },
    { id: "claims", label: "Claims", href: `/projects/${header.id}/claims` },
  ];
  const p = running ? progress(running.status) : null;

  return (
    <header className="border-b bg-card">
      <div className="mx-auto flex max-w-[1280px] flex-col gap-3.5 px-8 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1">
            <Link href="/" className="flex w-fit items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
              <span aria-hidden="true" className="inline-block size-3.5 rounded bg-primary" />
              Mini Promptwatch <span aria-hidden="true">/</span> Projects
            </Link>
            <h1 className="text-xl font-semibold tracking-tight">
              {header.name} · {header.domain}
            </h1>
            <p className="flex flex-wrap items-center gap-1.5 text-[13px] text-foreground/70">
              <RunMeta header={header} now={now} />
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="icon" asChild className={cn(tab === "settings" && "border-foreground/70 bg-muted")}>
              <Link
                href={`/projects/${header.id}/settings`}
                aria-label="Project settings"
                title="Project settings"
                aria-current={tab === "settings" ? "page" : undefined}
              >
                <Settings aria-hidden="true" />
              </Link>
            </Button>
            <Button onClick={onRunNow} disabled={running !== null || starting}>
              {running || starting ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Play aria-hidden="true" />}
              {running || starting ? "Running" : "Run now"}
            </Button>
          </div>
        </div>

        {p ? (
          <div role="status" className="flex items-center gap-3 text-[13px]">
            <span className="whitespace-nowrap font-medium">{p.label}</span>
            <span className="h-1 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <span
                className={cn("block h-1 rounded-full bg-primary transition-[width]", p.fraction === null && "w-full animate-pulse opacity-40")}
                style={p.fraction === null ? undefined : { width: `${Math.round(p.fraction * 100)}%` }}
              />
            </span>
          </div>
        ) : null}

        <nav aria-label="Project sections" className="flex gap-1 overflow-x-auto">
          {tabs.map((t) => (
            <Link
              key={t.id}
              href={t.href}
              aria-current={tab === t.id ? "page" : undefined}
              className={cn(
                // Inset outline: the scrolling nav would clip one drawn outside the link.
                "border-b-2 px-3 py-2 text-sm focus-visible:-outline-offset-2",
                tab === t.id ? "border-foreground font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
              {t.count !== undefined ? <span className="ml-1 text-xs text-muted-foreground">{t.count}</span> : null}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
