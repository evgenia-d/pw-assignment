"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { overviewResponseSchema } from "@/contract/overview";
import type { VisibilityMode } from "@/domain/visibility";
import { useProjectRun } from "@/features/project/run-context";
import { EmptyState } from "@/ui/empty-state";
import { ErrorCard } from "@/ui/error-card";
import { timeAgo } from "@/ui/format";
import { useApi } from "@/ui/use-api";
import { VisibilitySection } from "./visibility-section";

/** `?prompts=unprompted` keeps the toggle in the URL, so a link can open Overview on the fair view. */
const MODE_PARAM = "prompts";

function OverviewSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading overview" className="flex flex-col gap-3 rounded-[10px] border bg-card p-5">
      <Skeleton className="h-5 w-24" />
      <Skeleton className="h-5 w-2/3" />
      {Array.from({ length: 5 }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

export function OverviewScreen({ projectId }: { projectId: string }) {
  const { activeRunId, resultsVersion, runNow, starting } = useProjectRun();
  const overview = useApi(`/api/projects/${projectId}/overview`, overviewResponseSchema, resultsVersion);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const mode: VisibilityMode = params.get(MODE_PARAM) === "unprompted" ? "unprompted" : "all";

  const setMode = (next: VisibilityMode) => {
    const q = new URLSearchParams(params);
    if (next === "all") q.delete(MODE_PARAM);
    else q.set(MODE_PARAM, next);
    const qs = q.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  if (overview.status === "loading") return <OverviewSkeleton />;
  if (overview.status === "error") return <ErrorCard message={overview.message} onRetry={overview.retry} />;

  const { run, visibility } = overview.data;
  if (!run || !visibility) {
    return (
      <section className="rounded-[10px] border bg-card">
        <EmptyState
          title="Run your prompts to see visibility and accuracy"
          description={activeRunId ? "The first run is in progress; results appear here when it finishes." : undefined}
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

  return (
    <>
      {activeRunId ? (
        <p role="status" className="text-[13px] text-foreground/70" suppressHydrationWarning>
          Showing results from the run {timeAgo(run.finishedAt ?? run.createdAt, Date.now())} until the new one finishes ·{" "}
          <Link href={`/projects/${projectId}/prompts`} className="font-medium text-foreground underline decoration-ring underline-offset-[3px]">
            See progress
          </Link>
        </p>
      ) : null}
      <VisibilitySection projectId={projectId} visibility={visibility} mode={mode} onModeChange={setMode} />
    </>
  );
}
