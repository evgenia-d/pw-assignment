import { Info } from "lucide-react";
import type { ReactNode } from "react";

/**
 * A "how to read this" line: soft blue with an info icon. Not a warning (yellow, StaleBanner) and not a
 * status: `role="note"`, so screen readers don't announce it as an update.
 */
export function InfoNote({ children }: { children: ReactNode }) {
  return (
    <div role="note" className="flex items-start gap-2 rounded-lg bg-info-bg px-3 py-2 text-sm leading-5 text-info">
      <Info className="mt-0.5 size-[15px] shrink-0" aria-hidden="true" />
      <p>{children}</p>
    </div>
  );
}
