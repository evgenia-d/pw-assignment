import type { ReactNode } from "react";

/** A labelled form field with an optional hint and an inline error (announced, tied to the input by id). */
export function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string | undefined; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {hint && !error ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs text-outcome-conflicting">
          {error}
        </p>
      ) : null}
    </div>
  );
}
