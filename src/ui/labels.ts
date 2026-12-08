/** Display names for providers and run stages: one place, so headers, tables and aria-labels agree. */
import { ANSWER_ERROR_MESSAGES, type AnswerErrorType } from "@/domain/answer-errors";
import type { ClaimCategory } from "@/domain/claims";
import type { AnswerStatus, Provider, RunStage } from "@/domain/runs";
import type { SourceType } from "@/domain/url";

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
