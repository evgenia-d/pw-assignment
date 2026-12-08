"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { overviewResponseSchema } from "@/contract/overview";
import type { VisibilityMode } from "@/domain/visibility";
import { NoRunState } from "@/features/project-shell/no-run-state";
import { useProjectRun } from "@/features/project-shell/run-context";
import { ErrorCard } from "@/ui/error-card";
import { PreviousRunNote } from "@/ui/previous-run-note";
import { useApi } from "@/ui/use-api";
import { AccuracyCard } from "./accuracy-card";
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
  const { activeRunId, runStatus, resultsVersion } = useProjectRun();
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

  const { brand, run, visibility, accuracy } = overview.data;
  if (!run || !visibility || !accuracy) {
    return (
      <section className="rounded-[10px] border bg-card">
        <NoRunState title="Run your prompts to see visibility and accuracy" waiting="The first run is in progress; results appear here when it finishes." />
      </section>
    );
  }

  return (
    <>
      {/* After the first poll: until then a Re-check would get the Run wording and its progress link. */}
      {activeRunId && runStatus ? <PreviousRunNote projectId={projectId} run={run} recheck={runStatus.run.trigger === "recheck"} progressLink /> : null}
      <VisibilitySection projectId={projectId} visibility={visibility} mode={mode} onModeChange={setMode} />
      <AccuracyCard projectId={projectId} domain={brand.domain} accuracy={accuracy} />
    </>
  );
}
