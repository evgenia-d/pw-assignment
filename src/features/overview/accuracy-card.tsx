import { ChevronRight, CircleCheck, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { OverviewResponse } from "@/contract/overview";
import type { Accuracy } from "@/domain/score";
import { OUTCOMES, type Outcome } from "@/domain/verdicts";
import { cn } from "@/lib/utils";
import { money, plural } from "@/ui/format";
import { PROVIDER_LABELS } from "@/ui/labels";
import { outcomeStatus, needsUpdateStatus } from "@/ui/status-map";
import { type LookLine, lineText, worthALookLines } from "./worth-a-look-lines";

type AccuracyData = NonNullable<OverviewResponse["accuracy"]>;

const pct = (a: Accuracy) => (a.score === null ? "—" : `${Math.round(a.score * 100)}%`);

/** Confirmed / Conflicting / Inconclusive as one bar, with a legend that carries icon + text. */
function Breakdown({ overall }: { overall: Accuracy }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex h-2 overflow-hidden rounded-sm bg-muted" aria-hidden="true">
        {OUTCOMES.map((o) => (overall[o] > 0 ? <span key={o} className={outcomeStatus[o].barClass} style={{ width: `${(overall[o] / overall.checked) * 100}%` }} /> : null))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px]">
        {OUTCOMES.map((o: Outcome) => {
          const s = outcomeStatus[o];
          const Icon = s.icon;
          return (
            <li key={o} className="flex items-center gap-1.5">
              <Icon className={cn("size-3.5", s.textClass)} aria-hidden="true" />
              {s.label} <span className="tabular-nums text-muted-foreground">{overall[o]}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const LINE_ICON: Record<LookLine["kind"], { icon: LucideIcon; className: string }> = {
  conflicting: { icon: outcomeStatus.conflicting.icon, className: outcomeStatus.conflicting.textClass },
  inconclusive: { icon: outcomeStatus.inconclusive.icon, className: outcomeStatus.inconclusive.textClass },
  check_failed: { icon: outcomeStatus.check_failed.icon, className: outcomeStatus.check_failed.textClass },
  needs_update: { icon: needsUpdateStatus.icon, className: needsUpdateStatus.textClass },
  needs_update_none: { icon: CircleCheck, className: "text-muted-foreground" },
};

function Line({ line }: { line: LookLine }) {
  const { icon: Icon, className } = LINE_ICON[line.kind];
  return (
    <li className="flex items-start gap-2 text-[13.5px] leading-5">
      <Icon className={cn("mt-0.5 size-[15px] shrink-0", className)} aria-hidden="true" />
      <span>
        {line.parts.map((p, i) =>
          typeof p === "string" ? (
            p
          ) : (
            <Link key={i} href={p.href} className="font-medium underline decoration-ring underline-offset-[3px]">
              {p.text}
            </Link>
          ),
        )}
      </span>
    </li>
  );
}

/** "Run cost $2.84 · about $0.066 per claim checked", expanding to the four stages. */
function CostLine({ cost }: { cost: AccuracyData["cost"] }) {
  const stages: { label: string; value: string }[] = [
    // One precision for every row, so the column lines up.
    { label: "Answers", value: cost.answersReused ? "reused from an earlier run" : money(cost.answer, { cents: true }) },
    { label: "Claim extraction", value: money(cost.extract, { cents: true }) },
    { label: "Grouping", value: money(cost.group, { cents: true }) },
    { label: "Checking", value: money(cost.judge, { cents: true }) },
  ];
  return (
    <details className="group text-[13px] text-foreground/80">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" aria-hidden="true" />
        Run cost {money(cost.total)}
        {cost.perGroupChecked !== null ? ` · about ${money(cost.perGroupChecked)} per claim checked` : " · per claim checked —"}
      </summary>
      <dl className="mt-2 grid max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-1 pl-5 tabular-nums">
        {stages.map((s) => (
          <div key={s.label} className="contents">
            <dt className="text-muted-foreground">{s.label}</dt>
            <dd className="text-right">{s.value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-1 pl-5 text-[12px] text-muted-foreground">
        Per claim = (extraction + grouping + checking) ÷ {plural(cost.groupsChecked, "claim")} checked. A claim several answers state is checked
        once; the score counts each answer&apos;s mention.
      </p>
    </details>
  );
}

export function AccuracyCard({ projectId, domain, accuracy }: { projectId: string; domain: string; accuracy: AccuracyData }) {
  const { overall, byProvider } = accuracy;
  const lines = worthALookLines(accuracy.worthALook, projectId, domain, overall.checked);
  return (
    <section aria-labelledby="acc-h" className="grid gap-6 rounded-[10px] border bg-card px-5 py-[18px] md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <div className="flex flex-col gap-4">
        <h2 id="acc-h" className="text-[15px] font-semibold">
          Accuracy
        </h2>
        <div className="flex flex-col gap-1">
          <p className="flex items-baseline gap-2">
            <span className="text-3xl font-semibold tabular-nums">{pct(overall)}</span>
            <span className="text-[13px] text-muted-foreground">
              {overall.checked === 0 ? "No claims checked yet" : `${overall.confirmed} of ${plural(overall.checked, "claim mention")} confirmed`}
            </span>
          </p>
          <p className="text-[12.5px] text-muted-foreground">Confirmed claim mentions ÷ checked claim mentions (Inconclusive counts as checked).</p>
          {overall.confirmedThirdPartyOnly > 0 ? (
            <p className="text-[12.5px] text-muted-foreground">
              {overall.confirmedThirdPartyOnly} of the {overall.confirmed} confirmed {overall.confirmedThirdPartyOnly === 1 ? "rests" : "rest"} only on third-party pages; the score counts {overall.confirmedThirdPartyOnly === 1 ? "it" : "them"}.
            </p>
          ) : null}
        </div>
        {overall.checked > 0 ? <Breakdown overall={overall} /> : null}
        {byProvider.length > 0 ? (
          <ul aria-label="Accuracy by model" className="flex flex-col divide-y divide-muted border-t border-muted">
            {byProvider.map((p) => (
              <li key={p.provider} className="flex items-baseline justify-between gap-3 py-2 text-[13.5px]">
                <span>
                  {PROVIDER_LABELS[p.provider]} <span className="font-mono text-[11px] text-muted-foreground">{p.modelId}</span>
                </span>
                <span className="tabular-nums">
                  <span className="font-medium">{pct(p.accuracy)}</span>
                  {p.accuracy.checked > 0 ? <span className="text-muted-foreground"> · {p.accuracy.confirmed} of {p.accuracy.checked}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="flex flex-col gap-4 md:border-l md:border-muted md:pl-6">
        <h3 className="text-[15px] font-semibold">Worth a look</h3>
        <ul className="flex flex-col gap-2.5" aria-label="Worth a look">
          {lines.map((line) => (
            <Line key={lineText(line)} line={line} />
          ))}
        </ul>
        <div className="mt-auto border-t border-muted pt-3">
          <CostLine cost={accuracy.cost} />
        </div>
      </div>
    </section>
  );
}
