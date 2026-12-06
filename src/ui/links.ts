/** Links into a tab already filtered: built here so the URL keys and values match what the tab parses. */
import type { GroupStatus } from "@/domain/claim-view";
import type { ShowFilter } from "@/domain/problem-cells";

/** Prompts tab URL keys: `?show=conflicting&q=jira&answer=<id>`. */
export const PROMPT_PARAMS = { show: "show", q: "q", answer: "answer" } as const;

export function promptsHref(projectId: string, show: ShowFilter): string {
  const base = `/projects/${projectId}/prompts`;
  return show === "all" ? base : `${base}?${new URLSearchParams({ [PROMPT_PARAMS.show]: show }).toString()}`;
}

/** Claims tab URL keys: `?outcome=conflicting&category=pricing&model=openai&needs=update&claim=<id>`. */
export const CLAIM_PARAMS = { outcome: "outcome", category: "category", model: "model", needsUpdate: "needs", claim: "claim" } as const;

/** The value of `?needs=` that turns the Needs update chip on. */
export const NEEDS_UPDATE_ON = "update";

export function claimsHref(projectId: string, filter: { outcome?: GroupStatus; needsUpdate?: boolean; claim?: string }): string {
  const q = new URLSearchParams();
  if (filter.outcome) q.set(CLAIM_PARAMS.outcome, filter.outcome);
  if (filter.needsUpdate) q.set(CLAIM_PARAMS.needsUpdate, NEEDS_UPDATE_ON);
  if (filter.claim) q.set(CLAIM_PARAMS.claim, filter.claim);
  const qs = q.toString();
  return `/projects/${projectId}/claims${qs ? `?${qs}` : ""}`;
}
