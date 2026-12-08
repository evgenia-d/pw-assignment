/**
 * The one place outcome and verdict labels, icons and colors are defined. Badges, list grouping
 * and aria-labels all read it, so a status is always shown as icon + text and never by color alone.
 */
import {
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleHelp,
  CircleMinus,
  CircleSlash,
  CircleX,
  FilePenLine,
  type LucideIcon,
} from "lucide-react";
import type { GroupStatus } from "@/domain/claim-view";
import type { Verdict } from "@/domain/verdicts";

export interface StatusStyle {
  label: string;
  icon: LucideIcon;
  /** Token classes for the icon and text. */
  textClass: string;
  /** Token classes for a tinted background (badges, highlighted rows). */
  bgClass: string;
  /** Token classes for a solid fill (the Overview breakdown bar). */
  barClass: string;
}

const confirmed = { textClass: "text-outcome-confirmed", bgClass: "bg-outcome-confirmed-bg", barClass: "bg-outcome-confirmed" };
const conflicting = { textClass: "text-outcome-conflicting", bgClass: "bg-outcome-conflicting-bg", barClass: "bg-outcome-conflicting" };
const inconclusive = { textClass: "text-outcome-inconclusive", bgClass: "bg-outcome-inconclusive-bg", barClass: "bg-outcome-inconclusive/40" };

/** Claim outcomes, plus "check_failed": the judge failed, so the claim has no outcome ("Couldn't check"). */
export type OutcomeStatus = GroupStatus;

export const outcomeStatus: Record<OutcomeStatus, StatusStyle> = {
  conflicting: { label: "Conflicting", icon: CircleX, ...conflicting },
  inconclusive: { label: "Inconclusive", icon: CircleHelp, ...inconclusive },
  confirmed: { label: "Confirmed", icon: CircleCheck, ...confirmed },
  check_failed: { label: "Couldn't check", icon: CircleDashed, ...inconclusive },
};

/** "Needs update": the brand's own pages disagree with each other (a flag on a claim, not an outcome). */
export const needsUpdateStatus: StatusStyle = { label: "Needs update", icon: FilePenLine, textClass: "text-warning", bgClass: "bg-warning-bg", barClass: "bg-warning" };

/** Order of outcome groups in lists: problems first. */
export const OUTCOME_ORDER: readonly OutcomeStatus[] = ["conflicting", "inconclusive", "confirmed", "check_failed"];

/** Per-source verdicts, plus "unavailable": the page couldn't be read (not a verdict). */
export type VerdictStatus = Verdict | "unavailable";

export const verdictStatus: Record<VerdictStatus, StatusStyle> = {
  supports: { label: "Supports", icon: CircleCheck, ...confirmed },
  contradicts: { label: "Contradicts", icon: CircleX, ...conflicting },
  mixed: { label: "Mixed", icon: CircleAlert, ...conflicting },
  nothing_relevant: { label: "Nothing relevant", icon: CircleMinus, ...inconclusive },
  unavailable: { label: "Unavailable", icon: CircleSlash, ...inconclusive },
};
