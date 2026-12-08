"use client";
import { Ellipsis } from "lucide-react";
import { type KeyboardEvent, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

export interface MenuItem {
  label: string;
  onSelect: () => void;
  destructive?: boolean;
}

/** Gap between the ⋯ button and its menu, in px. */
const GAP = 4;

/**
 * Where the menu goes: under the button, right edges aligned, or above it when it doesn't fit below the
 * viewport. Fixed to the viewport, so a scrolling or clipping parent (the table's overflow wrapper) can't
 * cut it off.
 */
function placeMenu(menu: HTMLElement, button: DOMRect): void {
  // clientWidth/Height leave out a classic (always-visible) scrollbar; innerWidth would shift the menu left by it.
  const viewport = document.documentElement;
  const below = button.bottom + GAP + menu.offsetHeight <= viewport.clientHeight;
  menu.style.top = `${String(below ? button.bottom + GAP : Math.max(GAP, button.top - GAP - menu.offsetHeight))}px`;
  menu.style.right = `${String(viewport.clientWidth - button.right)}px`;
}

/**
 * A "⋯" button with a small menu of actions. Opens with focus on the first item; arrow keys move between
 * items; Escape, Tab out, a click elsewhere, scrolling or resizing closes it.
 */
export function RowMenu({ label, items, buttonId }: { label: string; items: readonly MenuItem[]; buttonId?: string }) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Placed before paint, so the menu never shows in the wrong place for a frame.
  useLayoutEffect(() => {
    if (open && buttonRef.current && menuRef.current) placeMenu(menuRef.current, buttonRef.current.getBoundingClientRect());
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // preventScroll: a scroll would close the menu (below).
    rootRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    // A fixed menu would drift away from its row; close it instead, and keep focus off <body>.
    const onMove = (e: Event) => {
      if (e.target instanceof Node && menuRef.current?.contains(e.target)) return;
      if (menuRef.current?.contains(document.activeElement)) buttonRef.current?.focus({ preventScroll: true });
      setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [open]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!open) return;
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      buttonRef.current?.focus();
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const itemEls = [...(rootRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = itemEls.indexOf(document.activeElement as HTMLElement);
    const next = (at + (e.key === "ArrowDown" ? 1 : itemEls.length - 1)) % itemEls.length;
    itemEls[next]?.focus();
  };

  return (
    <div
      ref={rootRef}
      className="relative"
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        if (!rootRef.current?.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        id={buttonId}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => {
          setOpen((o) => !o);
        }}
        className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Ellipsis className="size-4" aria-hidden="true" />
      </button>
      {open ? (
        <div
          ref={menuRef}
          id={id}
          role="menu"
          aria-label={label}
          className="fixed z-20 flex min-w-36 flex-col rounded-md border bg-card p-1 shadow-lg"
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                // Focus back on ⋯ first: a dialog the action opens returns focus to it when it closes.
                buttonRef.current?.focus();
                setOpen(false);
                item.onSelect();
              }}
              className={`rounded px-3 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted ${item.destructive ? "text-destructive" : ""}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
