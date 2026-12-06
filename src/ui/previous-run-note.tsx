import Link from "next/link";
import { timeAgo } from "./format";

/** While a run is active, Overview and Claims keep the previous finished run and say so. */
export function PreviousRunNote({ projectId, run }: { projectId: string; run: { createdAt: string; finishedAt: string | null } }) {
  return (
    <p role="status" className="text-[13px] text-foreground/70" suppressHydrationWarning>
      Showing results from the run {timeAgo(run.finishedAt ?? run.createdAt, Date.now())} until the new one finishes ·{" "}
      <Link href={`/projects/${projectId}/prompts`} className="font-medium text-foreground underline decoration-ring underline-offset-[3px]">
        See progress
      </Link>
    </p>
  );
}
