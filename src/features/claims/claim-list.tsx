"use client";
import { Globe } from "lucide-react";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import type { ClaimGroupView } from "@/contract/claims";
import { cn } from "@/lib/utils";
import { CollapsibleGroup } from "@/ui/collapsible-group";
import { plural } from "@/ui/format";
import { CATEGORY_LABELS } from "@/ui/labels";
import { needsUpdateStatus, outcomeStatus } from "@/ui/status-map";
import type { Section } from "./filters";

/** Keys that move focus between claim rows (the list is one tab stop per section, not one per row). */
const MOVE_KEYS = new Set(["ArrowDown", "ArrowUp", "Home", "End"]);

/** Rows a keyboard user can reach: those not inside a collapsed section. */
function visibleRows(nav: HTMLElement): HTMLButtonElement[] {
  return Array.from(nav.querySelectorAll<HTMLButtonElement>("[data-claim-row]")).filter((el) => el.closest("[hidden]") === null);
}

function moveFocus(event: KeyboardEvent<HTMLButtonElement>) {
  if (!MOVE_KEYS.has(event.key)) return;
  const nav = event.currentTarget.closest("nav");
  if (!nav) return;
  event.preventDefault();
  const rows = visibleRows(nav);
  const i = rows.indexOf(event.currentTarget);
  const next = event.key === "Home" ? rows[0] : event.key === "End" ? rows[rows.length - 1] : rows[i + (event.key === "ArrowDown" ? 1 : -1)];
  next?.focus();
}

/** Space the sticky section header takes at the top of the list's scroll box. */
const STICKY_HEADER = 40;

/** Scrolls the list's own box (never the page) so the selected row shows, centred, when it is out of view. */
function revealRow(nav: HTMLElement, id: string) {
  const box = nav.parentElement;
  const row = nav.querySelector<HTMLElement>(`[data-claim-row="${CSS.escape(id)}"]`);
  if (!box || !row || row.closest("[hidden]") !== null) return;
  const boxRect = box.getBoundingClientRect();
  const rowRect = row.getBoundingClientRect();
  // The box can reach below the window at page scroll 0: only what's on screen counts as in view.
  if (rowRect.top >= boxRect.top + STICKY_HEADER && rowRect.bottom <= Math.min(boxRect.bottom, window.innerHeight)) return;
  box.scrollTop += rowRect.top - boxRect.top - (box.clientHeight - rowRect.height) / 2;
}

function ClaimRow({ group, selected, tabStop, hintId, onSelect, onFocus }: { group: ClaimGroupView; selected: boolean; tabStop: boolean; hintId: string; onSelect: () => void; onFocus: () => void }) {
  return (
    <li>
      <button
        type="button"
        data-claim-row={group.id}
        tabIndex={tabStop ? 0 : -1}
        // On the row, not the nav: a description is read when its element takes focus.
        aria-describedby={hintId}
        aria-current={selected ? "true" : undefined}
        onClick={onSelect}
        onFocus={onFocus}
        onKeyDown={moveFocus}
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
          {group.needsUpdate ? (
            <span className={cn("inline-flex items-center gap-1 rounded px-1.5 py-px font-medium", needsUpdateStatus.bgClass, needsUpdateStatus.textClass)}>
              <needsUpdateStatus.icon className="size-3" aria-hidden="true" />
              {needsUpdateStatus.label}
            </span>
          ) : null}
        </span>
      </button>
    </li>
  );
}

/**
 * Claims grouped by outcome, problems first, under sticky collapsible headers. Keyboard: one tab stop per
 * section, arrow keys between rows, so Tab reaches the panel without passing every claim.
 */
export function ClaimList({ sections, selectedId, onSelect }: { sections: readonly Section[]; selectedId: string | null; onSelect: (id: string) => void }) {
  const navRef = useRef<HTMLElement>(null);
  const hintId = useId();
  // The row keyboard focus last stood on: it stays its section's tab stop.
  const [focusedId, setFocusedId] = useState<string | null>(null);

  // A deep link or a filter can select a row far down the list: bring it into view.
  useEffect(() => {
    if (navRef.current && selectedId) revealRow(navRef.current, selectedId);
  }, [selectedId]);

  return (
    <nav ref={navRef} aria-label="Claims" className="flex flex-col">
      <p id={hintId} className="sr-only">
        Arrow keys move between claims; Enter shows one. Tab leaves the section.
      </p>
      {sections.map((s) => {
        const style = outcomeStatus[s.status];
        const Icon = style.icon;
        // One tab stop per section: the row last focused, else the selected one, else the first.
        const tabStop = (s.groups.find((g) => g.id === focusedId) ?? s.groups.find((g) => g.id === selectedId) ?? s.groups[0])?.id;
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
                  tabStop={g.id === tabStop}
                  hintId={hintId}
                  onSelect={() => {
                    onSelect(g.id);
                  }}
                  onFocus={() => {
                    setFocusedId(g.id);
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
