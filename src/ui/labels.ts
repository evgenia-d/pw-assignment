/** Display names for providers and run stages: one place, so headers, tables and aria-labels agree. */
import { ANSWER_ERROR_MESSAGES, type AnswerErrorType, type AnswerWarningType } from "@/domain/answer-errors";
import type { ClaimCategory } from "@/domain/claims";
import type { AnswerStatus, Provider, RunStage } from "@/domain/runs";
import type { SourceType } from "@/domain/url";
import { MAX_PAGE_BYTES, type UnavailableReason } from "@/domain/evidence-vocab";

export const PROVIDER_LABELS: Record<Provider, string> = {
  anthropic: "Claude",
  openai: "GPT",
  perplexity: "Perplexity",
};

/** Header stage counter text while a run is in that stage. */
export const STAGE_LABELS: Record<RunStage, string> = {
  answers: "Asking models",
  mentions: "Finding mentions",
  extract: "Extracting claims",
  group: "Grouping claims",
  evidence: "Reading pages",
  judge: "Checking claims",
  outcomes: "Scoring",
};

export const CATEGORY_LABELS: Record<ClaimCategory, string> = {
  pricing: "Pricing",
  plans_limits: "Plans & limits",
  features: "Features",
  integrations: "Integrations",
  security_compliance: "Security & compliance",
  company_facts: "Company facts",
  other: "Other",
};

/** "Failed · Rate limited": an answer's error type as a short reason (the same fixed text the row stores). */
export function failureLabel(status: AnswerStatus, errorType: AnswerErrorType | null): string {
  if (status === "interrupted") return "Interrupted";
  return errorType ? ANSWER_ERROR_MESSAGES[errorType] : "Failed";
}

export const SOURCE_TYPE_LABELS: Record<SourceType, string> = {
  own: "Own site",
  competitor: "Competitor",
  third_party: "Third-party",
};

/**
 * Why a page wasn't read, as the Claims panel and snapshot dialog say it. Here, not in domain/evidence.ts:
 * that module parses HTML, and these client components must not pull the parser in. Wording from SPEC
 * Edge cases ("blocked: private address", "blocked by robots", "unsupported type").
 */
export const UNAVAILABLE_REASON_LABELS: Record<UnavailableReason, string> = {
  invalid_url: "invalid URL",
  unsupported_scheme: "blocked: not http(s)",
  unsupported_port: "blocked: non-standard port",
  private_address: "blocked: private address",
  robots: "blocked by robots",
  too_many_redirects: "too many redirects",
  http_error: "page returned an error",
  unsupported_type: "unsupported type",
  too_large: `page over ${String(MAX_PAGE_BYTES / 1024 / 1024)} MB`,
  timeout: "timed out",
  unreachable: "couldn't connect",
  near_empty: "near-empty page (likely rendered by JavaScript)",
  unreadable: "couldn't read page",
};

/**
 * What each warning on a succeeded answer means for the reader, one line each under the answer overlay's
 * meta line. The short stored label is ANSWER_ERROR_MESSAGES; this says what it changes ("claims were still checked").
 */
export const ANSWER_WARNING_NOTES: Record<AnswerWarningType, string> = {
  unreadable_body: `${ANSWER_ERROR_MESSAGES.unreadable_body}: this answer's citations and search count are unknown`,
  truncated: `${ANSWER_ERROR_MESSAGES.truncated}; its claims were still checked`,
  web_search_error: `${ANSWER_ERROR_MESSAGES.web_search_error} for this answer`,
};
