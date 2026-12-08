import Link from "next/link";
import { timeAgo } from "./format";

/**
 * While a run is active, the tabs keep the previous finished run and say so. A Re-check says it is
 * re-checking (it has no live cells, so no progress link); "See progress" is left out on Prompts itself.
 */
export function PreviousRunNote({ projectId, run, recheck, progressLink }: { projectId: string; run: { createdAt: string; finishedAt: string | null }; recheck: boolean; progressLink: boolean }) {
  const when = timeAgo(run.finishedAt ?? run.createdAt, Date.now());
  return (
    <p role="status" className="text-[13px] text-foreground/70" suppressHydrationWarning>
      {recheck ? `Re-checking claims… Showing results from the run ${when} until the check finishes` : `Showing results from the run ${when} until the new one finishes`}
      {progressLink && !recheck ? (
        <>
          {" · "}
          <Link href={`/projects/${projectId}/prompts`} className="font-medium text-foreground underline decoration-ring underline-offset-[3px]">
            See progress
          </Link>
        </>
      ) : null}
    </p>
  );
}
