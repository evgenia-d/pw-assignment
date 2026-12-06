/** Claims tab state read from the URL, and the browser-side filtering and grouping of the one API response. */
import type { ClaimGroupView } from "@/contract/claims";
import { GROUP_STATUSES, type GroupStatus } from "@/domain/claim-view";
import { CLAIM_CATEGORIES, type ClaimCategory } from "@/domain/claims";
import { PROVIDERS, type Provider } from "@/domain/runs";
import { OUTCOME_ORDER } from "@/ui/status-map";

export interface ClaimFilters {
  outcome: GroupStatus | null;
  category: ClaimCategory | null;
  model: Provider | null;
  needsUpdate: boolean;
  /** The selected group id. */
  claim: string | null;
}

/** URL keys: `?outcome=conflicting&category=pricing&model=openai&needs=update&claim=<id>`. */
export const FILTER_PARAMS = { outcome: "outcome", category: "category", model: "model", needsUpdate: "needs", claim: "claim" } as const;

function oneOf<T extends string>(values: readonly T[], raw: string | null): T | null {
  return values.find((v) => v === raw) ?? null;
}

/** Unknown values are ignored, so a stale link shows everything rather than nothing. */
export function parseFilters(params: URLSearchParams): ClaimFilters {
  return {
    outcome: oneOf(GROUP_STATUSES, params.get(FILTER_PARAMS.outcome)),
    category: oneOf(CLAIM_CATEGORIES, params.get(FILTER_PARAMS.category)),
    model: oneOf(PROVIDERS, params.get(FILTER_PARAMS.model)),
    needsUpdate: params.get(FILTER_PARAMS.needsUpdate) === "update",
    claim: params.get(FILTER_PARAMS.claim),
  };
}

export function filterGroups(groups: readonly ClaimGroupView[], f: ClaimFilters): ClaimGroupView[] {
  return groups.filter(
    (g) =>
      (f.outcome === null || g.status === f.outcome) &&
      (f.category === null || g.category === f.category) &&
      (f.model === null || (g.mentions.byProvider[f.model] ?? 0) > 0) &&
      (!f.needsUpdate || g.needsUpdate),
  );
}

export interface Section {
  status: GroupStatus;
  groups: ClaimGroupView[];
  /** Claim mentions in the section (header "N claims · N mentions"). */
  mentions: number;
}

/** Conflicting → Inconclusive → Confirmed → Couldn't check, each by mentions (most first); empty ones left out. */
export function sections(groups: readonly ClaimGroupView[]): Section[] {
  return OUTCOME_ORDER.flatMap((status) => {
    // Array.prototype.sort is stable: equal counts keep the server's order.
    const inSection = groups.filter((g) => g.status === status).sort((a, b) => b.mentions.total - a.mentions.total);
    if (inSection.length === 0) return [];
    return [{ status, groups: inSection, mentions: inSection.reduce((n, g) => n + g.mentions.total, 0) }];
  });
}

/** The group in `?claim=` when it is visible, else the first visible one. */
export function selectedGroup(visible: readonly ClaimGroupView[], claim: string | null): ClaimGroupView | null {
  return visible.find((g) => g.id === claim) ?? visible[0] ?? null;
}
