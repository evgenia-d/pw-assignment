import type { ReactNode } from "react";

/** Props `Field` hands its input so the label, hint and error are tied to it. */
export interface FieldControlProps {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
}

/**
 * A labelled form field with an optional hint and an inline error. The input gets the id, `aria-invalid`
 * and `aria-describedby` (the error, else the hint), so a screen reader reads them when the input is focused.
 * Errors aren't live regions: on a failed submit the form moves focus to the first invalid input instead
 * (`useFocusFirstInvalid`), so several errors don't all announce at once.
 */
export function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string | undefined;
  children: (control: FieldControlProps) => ReactNode;
}) {
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = error ? errorId : hint ? hintId : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children({ id, ...(describedBy ? { "aria-describedby": describedBy } : {}), ...(error ? { "aria-invalid": true } : {}) })}
      {hint && !error ? (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="text-xs text-outcome-conflicting">
          {error}
        </p>
      ) : null}
    </div>
  );
}
