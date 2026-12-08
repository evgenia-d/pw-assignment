import { Check, CircleMinus, Clock, LoaderCircle, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { outcomeStatus } from "./status-map";

/** What one Prompts cell shows. Every kind but "not_run" opens its answer. */
export type CellView =
  | { kind: "not_run" }
  | { kind: "queued"; answerId: string }
  | { kind: "asking"; answerId: string; startedAt: string | null }
  | { kind: "answered"; answerId: string }
  | { kind: "ok"; answerId: string }
  | { kind: "conflicting"; answerId: string; n: number }
  | { kind: "not_mentioned"; answerId: string }
  /** The brand's names changed after the run, so its stored count was cleared: mention unknown. */
  | { kind: "unknown"; answerId: string }
  | { kind: "failed"; answerId: string; reason: string };

/** "12s", "1m 05s": time since the call started. */
export function elapsed(startedAt: string | null, now: number): string {
  if (startedAt === null) return "";
  const s = Math.max(0, Math.floor((now - Date.parse(startedAt)) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
}

function Pill({ className, children }: { className: string; children: ReactNode }) {
  return <span className={cn("inline-flex h-6 items-center gap-1.5 rounded-full px-2 text-[12.5px] font-medium tabular-nums", className)}>{children}</span>;
}

function Content({ view, now }: { view: CellView; now: number }) {
  switch (view.kind) {
    case "not_run":
      return <span className="text-[12.5px] text-muted-foreground">Not run yet</span>;
    case "queued":
      return (
        <span className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
          <Clock className="size-3.5" aria-hidden="true" />
          Queued
        </span>
      );
    case "asking":
      return (
        <span className="inline-flex items-center gap-1.5 text-[12.5px] text-foreground/80">
          <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
          Asking <span className="tabular-nums text-muted-foreground">{elapsed(view.startedAt, now)}</span>
        </span>
      );
    case "answered":
    case "ok":
      return <Check className="size-4 text-muted-foreground/70" aria-hidden="true" />;
    case "conflicting": {
      const s = outcomeStatus.conflicting;
      const Icon = s.icon;
      return (
        <Pill className={cn(s.textClass, s.bgClass)}>
          <Icon className="size-3.5" aria-hidden="true" />
          {view.n} conflicting
        </Pill>
      );
    }
    case "unknown":
      return <span className="text-[12.5px] text-muted-foreground">—</span>;
    case "not_mentioned":
      return (
        <Pill className="bg-muted text-foreground/80">
          <CircleMinus className="size-3.5" aria-hidden="true" />
          Not mentioned
        </Pill>
      );
    case "failed":
      return (
        <span className="inline-flex flex-wrap items-center gap-2">
          <Pill className="bg-warning-bg text-warning">
            <TriangleAlert className="size-3.5" aria-hidden="true" />
            Failed
          </Pill>
          <span className="text-[12px] text-muted-foreground">{view.reason}</span>
        </span>
      );
  }
}

/**
 * One prompt × model cell: quiet (a faint check) unless something is wrong. A cell with an answer is a
 * button that opens it; `label` is its full accessible name, `hint` its hover text.
 */
export function CellStatus({ view, label, hint, now, selected, onOpen }: { view: CellView; label: string; hint: string | null; now: number; selected: boolean; onOpen: (() => void) | null }) {
  const base = "flex min-h-11 flex-1 items-center px-3 py-2 text-left";
  // The hint sits on a wrapper: on the labelled element itself, screen readers would read it after the label.
  return (
    <span title={hint ?? undefined} className="flex flex-1">
      <Inner view={view} label={label} now={now} selected={selected} onOpen={onOpen} base={base} />
    </span>
  );
}

function Inner({ view, label, now, selected, onOpen, base }: { view: CellView; label: string; now: number; selected: boolean; onOpen: (() => void) | null; base: string }) {
  if (!onOpen) {
    return (
      <span className={base} aria-label={label} role="img">
        <Content view={view} now={now} />
      </span>
    );
  }
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      // Lets the Prompts screen put focus back on this cell when the overlay closes on another model's answer.
      data-answer-id={view.kind === "not_run" ? undefined : view.answerId}
      onClick={onOpen}
      className={cn(base, "outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", selected && "bg-muted ring-2 ring-inset ring-ring")}
    >
      <Content view={view} now={now} />
    </button>
  );
}
