import { Globe } from "lucide-react";
import type { ClaimGroupView } from "@/contract/claims";
import { cn } from "@/lib/utils";
import { CollapsibleGroup } from "@/ui/collapsible-group";
import { plural } from "@/ui/format";
import { CATEGORY_LABELS } from "@/ui/labels";
import { outcomeStatus } from "@/ui/status-map";
import type { Section } from "./filters";

function ClaimRow({ group, selected, onSelect }: { group: ClaimGroupView; selected: boolean; onSelect: () => void }) {
  return (
    <li>
      <button
        type="button"
        aria-current={selected ? "true" : undefined}
        onClick={onSelect}
        className={cn(
          "flex w-full flex-col gap-1 border-b border-muted py-2.5 pl-[34px] pr-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          selected ? "bg-muted shadow-[inset_3px_0_0_var(--color-primary)]" : "hover:bg-muted/60",
        )}
      >
        <span className="text-[13.5px] font-medium leading-[19px]">
          <span className="sr-only">{outcomeStatus[group.status].label}: </span>
          {group.canonicalText}
        </span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted-foreground">
          <span>
            {CATEGORY_LABELS[group.category]} · ×{group.mentions.total}
          </span>
          {group.thirdPartyOnly ? (
            <span className="inline-flex items-center gap-1 text-foreground/80">
              <Globe className="size-3" aria-hidden="true" />
              Third-party only
            </span>
          ) : null}
          {group.needsUpdate ? <span className="rounded bg-warning-bg px-1.5 py-px font-medium text-warning">Needs update</span> : null}
        </span>
      </button>
    </li>
  );
}

/** Claims grouped by outcome, problems first, under sticky collapsible headers. */
export function ClaimList({ sections, selectedId, onSelect }: { sections: readonly Section[]; selectedId: string | null; onSelect: (id: string) => void }) {
  return (
    <nav aria-label="Claims" className="flex flex-col">
      {sections.map((s) => {
        const style = outcomeStatus[s.status];
        const Icon = style.icon;
        return (
          <CollapsibleGroup
            key={s.status}
            header={
              <span className="flex flex-1 items-center gap-2">
                <Icon className={cn("size-3.5", style.textClass)} aria-hidden="true" />
                <span className={cn("text-[12.5px] font-semibold", style.textClass)}>{style.label}</span>
                <span className="ml-auto text-[12px] text-muted-foreground">
                  {plural(s.groups.length, "claim")} · {plural(s.mentions, "mention")}
                </span>
              </span>
            }
          >
            <ul>
              {s.groups.map((g) => (
                <ClaimRow
                  key={g.id}
                  group={g}
                  selected={g.id === selectedId}
                  onSelect={() => {
                    onSelect(g.id);
                  }}
                />
              ))}
            </ul>
          </CollapsibleGroup>
        );
      })}
    </nav>
  );
}
