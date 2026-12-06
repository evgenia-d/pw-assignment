"use client";
import { X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { QuoteView, SnapshotResponse } from "@/contract/claims";
import { quoteOnPage } from "@/domain/claim-view";
import { UNAVAILABLE_REASON_LABELS } from "@/domain/evidence";
import { ErrorCard } from "./error-card";
import { pageLabel } from "./format";
import { SourceLink } from "./source-link";
import type { ApiState } from "./use-api";

/** "Dec 6, 2026, 13:20 UTC". */
function fetchTime(iso: string): string {
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" }) + " UTC";
}

function SnapshotText({ snapshot, quote }: { snapshot: SnapshotResponse; quote: QuoteView }) {
  const markRef = useRef<HTMLElement>(null);
  const text = snapshot.text;
  const marked = text !== null && quoteOnPage(text, quote);
  useEffect(() => {
    markRef.current?.scrollIntoView({ block: "center" });
  }, [marked]);

  if (text === null) {
    return <p className="text-sm text-muted-foreground">This page couldn&apos;t be read{snapshot.unavailableReason ? `: ${UNAVAILABLE_REASON_LABELS[snapshot.unavailableReason]}` : ""}.</p>;
  }
  return (
    <>
      {marked ? null : <p className="text-sm text-outcome-conflicting">The quote isn&apos;t in the stored text, so nothing is marked.</p>}
      {/* Page text rendered as text: the quote is marked by slicing at its verified offsets. */}
      <div className="whitespace-pre-line text-[13px] leading-relaxed text-foreground/85">
        {marked ? (
          <>
            {text.slice(0, quote.start)}
            <mark ref={markRef} className="rounded-sm bg-brand-highlight px-0.5 text-foreground">
              {text.slice(quote.start, quote.end)}
            </mark>
            {text.slice(quote.end)}
          </>
        ) : (
          text
        )}
      </div>
      {snapshot.truncated ? <p className="text-[12px] text-muted-foreground">Only the first 40,000 characters were stored and checked.</p> : null}
    </>
  );
}

/**
 * The stored text of a checked page with one quote marked by its offsets, the fetch time, and a link to
 * the live page. Native <dialog>: focus moves in, Escape closes, focus returns to the opener.
 */
export function SnapshotDialog({ page, quote, state, onClose }: { page: { url: string; finalUrl: string | null }; quote: QuoteView; state: ApiState<SnapshotResponse> & { retry: () => void }; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  // Before paint, so the dialog never shows inline for a frame.
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="snapshot-title"
      onClose={onClose}
      className="m-auto max-h-[85vh] open:flex w-[min(760px,92vw)] flex-col rounded-[10px] border bg-card p-0 text-foreground shadow-xl backdrop:bg-foreground/30"
    >
      <header className="flex items-start gap-3 border-b px-5 py-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 id="snapshot-title" className="truncate text-[15px] font-semibold">
            Snapshot · {pageLabel(page.finalUrl ?? page.url)}
          </h2>
          <p className="text-[12px] text-muted-foreground">
            {state.status === "ok" ? `Fetched ${fetchTime(state.data.fetchedAt)} · ` : null}The live page may have changed since. ·{" "}
            <SourceLink page={page} quote={quote.text} label="Open live page" />
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close snapshot"
          title="Close snapshot"
          onClick={() => {
            ref.current?.close();
          }}
        >
          <X aria-hidden="true" />
        </Button>
      </header>
      <div className="flex flex-col gap-3 overflow-y-auto px-5 py-4">
        {state.status === "loading" ? (
          <div aria-busy="true" aria-label="Loading snapshot" className="flex flex-col gap-2">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-4 w-full" />
            ))}
          </div>
        ) : state.status === "error" ? (
          <ErrorCard message={state.message} onRetry={state.retry} />
        ) : (
          <SnapshotText snapshot={state.data} quote={quote} />
        )}
      </div>
    </dialog>
  );
}
