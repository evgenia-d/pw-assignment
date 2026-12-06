"use client";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/utils";

/**
 * A native modal <dialog>, open while mounted: focus moves in, Escape closes, focus returns to the opener.
 * `onClose` runs when it closes for any reason; the caller unmounts it then. `close` is passed to children.
 */
export function ModalDialog({ labelledBy, onClose, className, children }: { labelledBy: string; onClose: () => void; className?: string; children: (close: () => void) => ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  // Before paint, so the dialog never shows inline for a frame.
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={labelledBy}
      onClose={onClose}
      className={cn("m-auto w-[min(520px,92vw)] rounded-[10px] border bg-card p-0 text-foreground shadow-xl backdrop:bg-foreground/30", className)}
    >
      {children(() => {
        ref.current?.close();
      })}
    </dialog>
  );
}
