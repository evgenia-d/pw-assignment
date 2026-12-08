import type { RunStatusResponse } from "@/contract/run";
import { STAGE_LABELS } from "./labels";

/**
 * Stage text and bar fill: answers and claim checks count up ("Asking models · 14/24", "Checking claims ·
 * 5/12"); the other stages show the stage only.
 */
export function progress(status: RunStatusResponse | null): { stage: string; label: string; fraction: number | null } {
  if (!status || status.run.status === "queued" || !status.run.stage) return { stage: "Starting", label: "Starting", fraction: null };
  const { stage } = status.run;
  const counted = (done: number, total: number) => ({ stage: STAGE_LABELS[stage], label: `${STAGE_LABELS[stage]} · ${done}/${total}`, fraction: total === 0 ? 0 : done / total });
  if (stage === "answers") {
    const { total, byStatus } = status.answers;
    return counted(byStatus.succeeded + byStatus.failed + byStatus.interrupted, total);
  }
  if (stage === "judge" && status.groups) return counted(status.groups.done, status.groups.total);
  return { stage: STAGE_LABELS[stage], label: STAGE_LABELS[stage], fraction: null };
}
