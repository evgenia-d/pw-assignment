import { cn } from "@/lib/utils";
import { type OutcomeStatus, outcomeStatus } from "./status-map";

/** A claim's outcome as icon + text on its tint. */
export function OutcomeBadge({ status, className }: { status: OutcomeStatus; className?: string }) {
  const s = outcomeStatus[status];
  const Icon = s.icon;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full border border-current/20 px-2 py-px text-[12px] font-medium", s.textClass, s.bgClass, className)}>
      <Icon className="size-3.5" aria-hidden="true" />
      {s.label}
    </span>
  );
}
