import { type VerdictStatus, verdictStatus } from "./status-map";

/** A page's verdict on a claim as icon + text ("Unavailable" when the page couldn't be read). */
export function VerdictLabel({ verdict }: { verdict: VerdictStatus }) {
  const s = verdictStatus[verdict];
  const Icon = s.icon;
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 text-[13px] font-medium ${s.textClass}`}>
      <Icon className="size-3.5" aria-hidden="true" />
      {s.label}
    </span>
  );
}
