import "server-only";
import type { ModelResponse, ProviderAnswer } from "@/contract/answer";
import type { Provider } from "@/domain/runs";

/** One answer model ("AI assistant") we track. Adapters are only created for providers with a key. */
export interface AnswerProvider {
  provider: Provider;
  modelId: string;
  /** One call, no retries (the caller retries). Throws the SDK's error on failure. */
  ask(prompt: string, signal: AbortSignal): Promise<ProviderAnswer>;
}

/** A provider split in two: the SDK call (recorded by scripts/record-answers.ts) and the pure parse of its result. */
export interface ProviderAdapter {
  provider: Provider;
  modelId: string;
  request(prompt: string, signal: AbortSignal): Promise<ModelResponse>;
  parse(response: ModelResponse): ProviderAnswer;
}
