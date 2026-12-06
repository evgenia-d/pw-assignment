/** Claims tab state read from the URL, and the browser-side filtering and grouping of the one API response. */
import type { ClaimGroupView } from "@/contract/claims";
import { GROUP_STATUSES, type GroupStatus } from "@/domain/claim-view";
import { CLAIM_CATEGORIES, type ClaimCategory } from "@/domain/claims";
import { PROVIDERS, type Provider } from "@/domain/runs";
import { CLAIM_PARAMS, NEEDS_UPDATE_ON } from "@/ui/links";
import { OUTCOME_ORDER } from "@/ui/status-map";

export interface ClaimFilters {
  outcome: GroupStatus | null;
  category: ClaimCategory | null;
  model: Provider | null;
  needsUpdate: boolean;
  /** The selected group id. */
  claim: string | null;
}

/** URL keys, shared with the links other tabs build (`claimsHref`). */
export const FILTER_PARAMS = CLAIM_PARAMS;

function oneOf<T extends string>(values: readonly T[], raw: string | null): T | null {
  return values.find((v) => v === raw) ?? null;
}

/**
 * Unknown values are ignored, so a stale link shows everything rather than nothing. Needs update is its own
 * view (see `withFilter`), so a URL that also carries dropdown values shows only Needs update.
 */
export function parseFilters(params: URLSearchParams): ClaimFilters {
  const needsUpdate = params.get(FILTER_PARAMS.needsUpdate) === NEEDS_UPDATE_ON;
  const dropdown = <T extends string>(values: readonly T[], key: ClaimParam) => (needsUpdate ? null : oneOf(values, params.get(key)));
  return {
    outcome: dropdown(GROUP_STATUSES, FILTER_PARAMS.outcome),
    category: dropdown(CLAIM_CATEGORIES, FILTER_PARAMS.category),
    model: dropdown(PROVIDERS, FILTER_PARAMS.model),
    needsUpdate,
    claim: params.get(FILTER_PARAMS.claim),
  };
}

type ClaimParam = (typeof FILTER_PARAMS)[keyof typeof FILTER_PARAMS];
const DROPDOWNS: readonly ClaimParam[] = [FILTER_PARAMS.outcome, FILTER_PARAMS.category, FILTER_PARAMS.model];

/**
 * The URL after one filter change. Needs update is its own view: every such claim is Conflicting and there are
 * only a few, so stacking it on the dropdowns mostly gives an empty list. Turning it on clears the dropdowns;
 * changing a dropdown turns it off. The selected claim is kept (it falls back to the first visible one).
 */
export function withFilter(params: URLSearchParams, key: ClaimParam, value: string | null): URLSearchParams {
  const q = new URLSearchParams(params);
  if (value === null) q.delete(key);
  else q.set(key, value);
  if (key === FILTER_PARAMS.needsUpdate && value !== null) for (const k of DROPDOWNS) q.delete(k);
  if (DROPDOWNS.includes(key)) q.delete(FILTER_PARAMS.needsUpdate);
  return q;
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
