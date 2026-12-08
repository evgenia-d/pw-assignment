import type { ProjectHeader } from "@/contract/project";
/** Small display formatters. Time comes in as an argument so render output is predictable. */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "just now", "4 min ago", "3 h ago", "2 days ago". */
export function timeAgo(iso: string, now: number): string {
  const diff = Math.max(0, now - Date.parse(iso));
  if (diff < MINUTE) return "just now";
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)} min ago`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)} h ago`;
  const days = Math.floor(diff / DAY);
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

/** "Dec 4, 2026" (UTC, so server and browser render the same text). */
export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** "Dec 6, 2026, 13:20 UTC". */
export function dateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" }) + " UTC";
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "linear.app" for "https://www.linear.app/pricing"; the input itself if it isn't a URL. */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** "linear.app/pricing": host and path, no scheme, query or trailing slash. */
export function pageLabel(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    return url;
  }
}

/** Labels for the pages an answer cites: the host, or host and path when another cited page shares that host. */
export function citeLabels(urls: readonly string[]): string[] {
  const hosts = urls.map(hostOf);
  return urls.map((url, i) => (hosts.filter((h) => h === hosts[i]).length > 1 ? pageLabel(url) : (hosts[i] ?? url)));
}

/**
 * Micro-dollars as money: "$2.84"; three decimals under $0.10 so a per-claim cost reads "$0.066", not
 * "$0.07"; null (a call with no known price) → "unknown", never "$0". `cents`: always two decimals, so
 * the rows of a breakdown line up ("$0.22", "$0.05", "$5.84").
 */
export function money(micros: number | null, { cents = false }: { cents?: boolean } = {}): string {
  if (micros === null) return "unknown";
  if (micros === 0) return cents ? "$0.00" : "$0";
  const dollars = micros / 1_000_000;
  if (cents) return dollars < 0.01 ? "<$0.01" : `$${dollars.toFixed(2)}`;
  if (dollars < 0.001) return "<$0.001";
  return `$${dollars.toFixed(dollars < 0.1 ? 3 : 2)}`;
}

/**
 * The header line for a run that failed or was interrupted after the shown one (or with no run to show).
 * The reason is one of the runner's fixed messages; an interrupted run's reason only repeats "interrupted".
 */
export function failedRunText(
  run: Pick<NonNullable<ProjectHeader["laterFailedRun"]>, "finishedAt" | "status" | "errorMessage">,
  now: number,
  hasShownRun: boolean,
): string {
  const when = run.finishedAt ? ` ${timeAgo(run.finishedAt, now)}` : "";
  const what = run.status === "failed" ? "failed" : "was interrupted";
  const reason = run.status === "failed" ? run.errorMessage : null;
  if (hasShownRun) return `The run${when} ${what}${reason ? ` (${reason})` : ""}, so this is the one before`;
  return `The run${when} ${what}${reason ? `: ${reason}` : ""}`;
}
