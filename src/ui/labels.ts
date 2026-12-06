/** Display names for providers and run stages: one place, so headers, tables and aria-labels agree. */
import type { ClaimCategory } from "@/domain/claims";
import type { FailureKind } from "@/domain/retry";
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

/** "Failed · Rate limited": an answer's error type (a failure kind, or one of our own) as a short reason. */
const FAILURE_LABELS: Record<string, string> = {
  rate_limit: "Rate limited",
  quota: "Out of credits",
  server: "Provider error",
  network: "Network error",
  timeout: "Timed out",
  client: "Request refused",
  invalid_response: "Unreadable response",
  run_ended: "Run ended",
  store_failed: "Couldn't store",
} satisfies Record<FailureKind | "store_failed", string>;

export function failureLabel(status: AnswerStatus, errorType: string | null): string {
  if (status === "interrupted") return "Interrupted";
  return (errorType ? FAILURE_LABELS[errorType] : undefined) ?? "Failed";
}

export const SOURCE_TYPE_LABELS: Record<SourceType, string> = {
  own: "Own site",
  competitor: "Competitor",
  third_party: "Third-party",
};
