/** Display names for providers and run stages: one place, so headers, tables and aria-labels agree. */
import type { ClaimCategory } from "@/domain/claims";
import type { Provider, RunStage } from "@/domain/runs";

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
