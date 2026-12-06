import type { ReactNode } from "react";
import { differingWords } from "@/domain/comparison";

/** Past this many characters the two values stack in rows, with the differing words marked. */
const STACK_AT = 24;

function Marked({ text, other }: { text: string; other: string }) {
  return (
    <>
      {differingWords(text, other).map((p, i) =>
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

/**
 * "AI answers say $8" ≠ "linear.app says $10" for a Conflicting claim. `aiNote` sits under the AI side
 * (which site the answers cite). Long values stack in two rows.
 */
export function ComparisonBlock({ ai, page, pageName, aiNote }: { ai: string; page: string; pageName: string; aiNote?: ReactNode }) {
  const stacked = ai.length > STACK_AT || page.length > STACK_AT;
  if (stacked) {
    return (
      <dl className="flex flex-col gap-3 text-[15px]">
        <div className="flex flex-col gap-1">
          <dt className="text-[12px] text-muted-foreground">AI answers say</dt>
          <dd className="font-medium">
            <Marked text={ai} other={page} />
          </dd>
          {aiNote ? <dd className="text-[12px] text-muted-foreground">{aiNote}</dd> : null}
        </div>
        <div className="flex flex-col gap-1">
          <dt className="text-[12px] text-muted-foreground">{pageName} says</dt>
          <dd className="font-medium">
            <Marked text={page} other={ai} />
          </dd>
        </div>
      </dl>
    );
  }
  return (
    <dl className="grid grid-cols-[1fr_auto_1fr] items-start gap-4">
      <div className="flex flex-col gap-1">
        <dt className="text-[12px] text-muted-foreground">AI answers say</dt>
        <dd className="text-xl font-semibold text-outcome-conflicting">{ai}</dd>
        {aiNote ? <dd className="text-[12px] text-muted-foreground">{aiNote}</dd> : null}
      </div>
      <div aria-hidden="true" className="pt-5 text-xl text-muted-foreground">
        ≠
      </div>
      <div className="flex flex-col gap-1">
        <dt className="text-[12px] text-muted-foreground">{pageName} says</dt>
        <dd className="text-xl font-semibold">{page}</dd>
      </div>
    </dl>
  );
}
