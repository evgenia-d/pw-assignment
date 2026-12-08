/** The Claims panel's one-line summary and "N of M cite host" choice: factual statements, so tested here, not in the component. */
import type { ClaimGroupView } from "@/contract/claims";
import type { EvidenceTier } from "@/domain/evidence-vocab";
import type { Verdict } from "@/domain/verdicts";

interface PageVerdict {
  tier: EvidenceTier;
  /** null = the page couldn't be read. */
  verdict: Verdict | null;
}

/** The one line a Confirmed, Inconclusive or Couldn't-check claim gets instead of a comparison. */
export function summaryLine(group: Pick<ClaimGroupView, "status" | "thirdPartyOnly" | "sourcesDisagree"> & { sources: readonly PageVerdict[] }, brandDomain: string): string | null {
  // "Doesn't mention" only when at least one own page was read; otherwise it is unknown, not silent.
  const ownRead = group.sources.some((s) => s.tier === "own" && s.verdict !== null);
  if (group.status === "confirmed" && group.thirdPartyOnly) {
    return ownRead ? `${brandDomain} doesn't mention this. If it matters, state it on your own site.` : `No ${brandDomain} page could be read; third-party pages state this.`;
  }
  if (group.status === "confirmed") return `${brandDomain} states this.`;
  if (group.status === "inconclusive" && group.sourcesDisagree) return `${ownRead ? `${brandDomain} doesn't mention this` : `No ${brandDomain} page could be read`}, and third-party pages disagree.`;
  if (group.status === "inconclusive") return group.sources.some((s) => s.verdict !== null) ? "No checked page states this." : "No checked page could be read.";
  return null;
}

/**
 * The page under "AI answers say …" ("3 of 5 cite g2.com"): the third-party page cited by the most of the
 * group's answers whose verdict is Supports or Mixed (SPEC, settled 2026-12-08). A contradicting page is
 * never named there: under the AI's value it would read as backing it. Ties keep first-cited order.
 */
export function citedNoteSource<S extends PageVerdict & { citedByCount: number }>(sources: readonly S[]): S | undefined {
  return sources
    .filter((s) => s.tier === "third_party" && s.citedByCount > 0 && (s.verdict === "supports" || s.verdict === "mixed"))
    .sort((a, b) => b.citedByCount - a.citedByCount)[0];
}
