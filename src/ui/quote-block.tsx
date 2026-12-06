import { FileText } from "lucide-react";
import { Button } from "@/components/ui/button";

/** A verified quote from a page, as text, with the button that opens the stored page at it. */
export function QuoteBlock({ text, onSnapshot }: { text: string; onSnapshot: () => void }) {
  return (
    <div className="flex items-start gap-3">
      <blockquote className="min-w-0 flex-1 whitespace-pre-line border-l-2 border-border pl-3 text-[13px] leading-relaxed text-foreground/80">{text}</blockquote>
      <Button variant="ghost" size="sm" className="h-7 px-2 text-[12px] text-muted-foreground" onClick={onSnapshot}>
        <FileText className="size-3.5" aria-hidden="true" />
        Snapshot
      </Button>
    </div>
  );
}
