import { cn } from "@/lib/utils";

export interface Chip {
  id: string;
  label: string;
  count?: number;
  pressed: boolean;
}

/** Toggle chips with counts; a chip with a count of 0 is disabled (nothing to show). */
export function FilterChips({ label, chips, onToggle }: { label: string; chips: readonly Chip[]; onToggle: (id: string) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {chips.map((c) => (
        <button
          key={c.id}
          type="button"
          aria-pressed={c.pressed}
          disabled={c.count === 0 && !c.pressed}
          onClick={() => {
            onToggle(c.id);
          }}
          className={cn(
            "inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40",
            c.pressed ? "border-primary bg-primary text-primary-foreground" : "bg-card text-foreground/80 hover:text-foreground",
          )}
        >
          {c.label}
          {c.count === undefined ? null : <span className={cn("tabular-nums", c.pressed ? "text-primary-foreground/80" : "text-muted-foreground")}>{c.count}</span>}
        </button>
      ))}
    </div>
  );
}
