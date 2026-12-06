import "server-only";
import type { ModelResponse, ProviderAnswer } from "@/contract/answer";
import type { Provider } from "@/domain/runs";
import { parseAnthropicResponse } from "./anthropic";
import { parseOpenAIResponse } from "./openai";
import { parsePerplexityResponse } from "./perplexity";

/** Each provider's pure response parser, for replaying recorded answers (fixture tests, record scripts). */
export const RESPONSE_PARSERS: Record<Provider, (response: ModelResponse) => ProviderAnswer> = {
  anthropic: parseAnthropicResponse,
  openai: parseOpenAIResponse,
  perplexity: parsePerplexityResponse,
};
