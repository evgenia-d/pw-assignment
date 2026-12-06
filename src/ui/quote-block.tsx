import { FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { verdictStatus } from "./status-map";

/** The verdict a deciding quote carries. */
export type QuoteTone = "supports" | "contradicts";

/**
 * A verified quote from a page, as text, with the button that opens the stored page at it. `tone` gives a
 * deciding quote its verdict's tint; `labelled` adds the verdict's icon and label, for a Mixed page whose
 * quotes go both ways (color alone must not tell them apart). Without a tone the quote is plain.
 */
export function QuoteBlock({ text, onSnapshot, tone, labelled = false }: { text: string; onSnapshot: () => void; tone?: QuoteTone; labelled?: boolean }) {
  const style = tone ? verdictStatus[tone] : null;
  const Icon = style?.icon;
  return (
    <div className={cn("flex items-start justify-between gap-3", style && ["rounded-md px-3.5 py-2.5", style.bgClass])}>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {style && Icon && labelled ? (
          <span className={cn("inline-flex items-center gap-1 text-[12px] font-medium", style.textClass)}>
            <Icon className="size-3.5" aria-hidden="true" />
            {style.label}
          </span>
        ) : null}
        <blockquote className={cn("whitespace-pre-line leading-relaxed", style ? "text-sm" : "text-[13px] text-foreground/70")}>“{text}”</blockquote>
      </div>
      <Button variant="outline" size="sm" className="h-7 shrink-0 px-2 text-[12px]" onClick={onSnapshot}>
        <FileText className="size-3.5" aria-hidden="true" />
        Snapshot
      </Button>
    </div>
  );
}
