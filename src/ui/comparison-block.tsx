import type { ReactNode } from "react";
import { type TextPart, comparisonParts, splitLead } from "@/domain/comparison";
import { cn } from "@/lib/utils";
import { verdictStatus } from "./status-map";

/** Past this many characters the two values stack in rows, with the differing words marked. */
const STACK_AT = 24;
/** A lead up to this long is shown at figure size ("$10"); a longer one is a phrase and is shown smaller. */
const FIGURE_AT = 8;

const contradicts = verdictStatus.contradicts;

function Marked({ parts }: { parts: readonly TextPart[] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.differs ? (
          <mark key={i} className="rounded-sm bg-outcome-conflicting-bg px-0.5 text-outcome-conflicting">
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

/** "$10 per user / month": the figure large, its unit small. */
function Value({ text }: { text: string }) {
  const { lead, rest } = splitLead(text);
  return (
    <dd className="flex flex-wrap items-baseline gap-x-1.5">
      <span className={cn("font-semibold tracking-tight", lead.length <= FIGURE_AT ? "text-[28px] leading-[34px]" : "text-xl leading-7")}>{lead}</span>
      {rest ? <span className="text-[13px] text-foreground/70">{rest}</span> : null}
    </dd>
  );
}

function PageLabel({ pageName }: { pageName: string }) {
  const Icon = contradicts.icon;
  return (
    <dt className={cn("inline-flex items-center gap-1 text-[12px] font-medium", contradicts.textClass)}>
      <Icon className="size-3.5" aria-hidden="true" />
      {pageName} says
    </dt>
  );
}

/**
 * "AI answers say $8" ≠ "linear.app says $10" for a Conflicting claim. `aiNote` sits under the AI side
 * (which site the answers cite), `pageLink` under the page side. Long values stack in two rows, the differing words marked when the two share most words.
 */
export function ComparisonBlock({ ai, page, pageName, aiNote, pageLink }: { ai: string; page: string; pageName: string; aiNote?: ReactNode; pageLink?: ReactNode }) {
  const stacked = ai.length > STACK_AT || page.length > STACK_AT;
  if (stacked) {
    const parts = comparisonParts(ai, page);
    return (
      <dl className="flex flex-col overflow-hidden rounded-[10px] border text-[15px]">
        <div className="flex flex-col gap-1 px-5 py-4">
          <dt className="text-[12px] text-muted-foreground">AI answers say</dt>
          <dd className="font-medium">
            <Marked parts={parts.ai} />
          </dd>
          {aiNote ? <dd className="text-[12px] text-foreground/70">{aiNote}</dd> : null}
        </div>
        <div className={cn("flex flex-col gap-1 border-t border-outcome-conflicting/20 px-5 py-4", contradicts.bgClass)}>
          <PageLabel pageName={pageName} />
          <dd className="font-medium">
            <Marked parts={parts.page} />
          </dd>
          {pageLink ? <dd className="text-[12px]">{pageLink}</dd> : null}
        </div>
      </dl>
    );
  }
  return (
    // The ≠ sits outside the <dl>, which may hold only its name/value groups.
    <div className="relative">
      <dl className="grid grid-cols-2 overflow-hidden rounded-[10px] border">
        <div className="flex min-w-0 flex-col gap-1 py-4 pl-5 pr-7">
          <dt className="text-[12px] text-muted-foreground">AI answers say</dt>
          <Value text={ai} />
          {aiNote ? <dd className="text-[12px] text-foreground/70">{aiNote}</dd> : null}
        </div>
        <div className={cn("flex min-w-0 flex-col gap-1 border-l border-outcome-conflicting/20 py-4 pl-7 pr-5", contradicts.bgClass)}>
          <PageLabel pageName={pageName} />
          <Value text={page} />
          {pageLink ? <dd className="text-[12px]">{pageLink}</dd> : null}
        </div>
      </dl>
      <span
        aria-hidden="true"
        className={cn(
          "absolute left-1/2 top-1/2 flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-outcome-conflicting/30 bg-card text-base font-semibold",
          contradicts.textClass,
        )}
      >
        ≠
      </span>
    </div>
  );
}
