import type { AnswerClaim } from "@/contract/answer-detail";
import type { PromptImpact } from "@/contract/prompts";
import { hostOf, plural } from "@/ui/format";

/** Longest page value shown inline ("linear.app says $10"); a longer one reads "linear.app disagrees". */
const MAX_INLINE_VALUE = 60;

/**
 * The line under a problem claim in the answer overlay. On Needs update the brand's own pages disagree
 * with each other, so "linear.app disagrees" would be wrong: some of its pages agree with the answer.
 */
export function claimNote(c: AnswerClaim, brandDomain: string): string {
  if (c.status === "conflicting") {
    if (c.needsUpdate) return `${brandDomain} pages disagree with each other`;
    if (!c.pageSays) return "A checked page disagrees";
    const host = hostOf(c.pageSays.url);
    return c.pageSays.value && c.pageSays.value.length <= MAX_INLINE_VALUE ? `${host} says ${c.pageSays.value}` : `${host} disagrees`;
  }
  if (c.status === "inconclusive") return c.sourcesDisagree ? "Third-party pages disagree" : "Not stated on any checked page";
  if (c.status === "check_failed") return "Couldn't check this claim";
  return "";
}

/** The delete dialog's line. Counts span every run; the table shows only one, so say so when there are more. */
export function deleteImpactLine(impact: Pick<PromptImpact, "answers" | "claimMentions" | "runs">): string {
  if (impact.answers === 0) return "It hasn't been run yet, so nothing else is deleted.";
  const across = impact.runs > 1 ? ` across ${String(impact.runs)} runs` : "";
  return `Deletes ${plural(impact.answers, "answer")} and ${plural(impact.claimMentions, "claim mention")}${across}.`;
}
