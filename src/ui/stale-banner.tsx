import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

/** SPEC: any change to prompts or settings after the last run → this banner, nothing recomputed. */
export function StaleBanner({ onRunNow, disabled }: { onRunNow: () => void; disabled: boolean }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 rounded-[10px] bg-warning-bg px-4 py-3 text-sm text-warning">
      <TriangleAlert className="size-4" aria-hidden="true" />
      <span>Prompts or settings changed since the last run. Results may be outdated.</span>
      <Button variant="link" size="sm" className="h-auto px-0 text-warning" onClick={onRunNow} disabled={disabled}>
        Run now
      </Button>
    </div>
  );
}
