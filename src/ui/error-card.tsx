import { CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export function ErrorCard({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-[10px] border bg-card px-5 py-4 text-sm">
      <CircleAlert className="size-4 text-outcome-conflicting" aria-hidden="true" />
      <span className="flex-1">Couldn&apos;t load this. {message}</span>
      <Button variant="outline" size="sm" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}
