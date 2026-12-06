import "server-only";
import { APICallError } from "ai";
import type { FailureKind } from "@/domain/retry";

export interface ClassifiedError {
  kind: FailureKind;
  /** Short, for the answer row and the UI. Provider messages carry no keys; bodies are never stored. */
  message: string;
  retryAfterMs?: number;
}

const MAX_MESSAGE = 300;
/** Error codes meaning "out of credits": a call that can't succeed on retry. */
const QUOTA_CODES = new Set(["insufficient_quota"]);
/** Provider wording for out of credits (Perplexity, Anthropic). Narrow on purpose: rate-limit 429s mention billing too. */
const QUOTA_TEXT = /requires paid credits|credit balance is too low|insufficient credits/i;
const NETWORK_CODES = new Set(["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN", "EPIPE", "UND_ERR_SOCKET"]);

function short(text: string): string {
  return text.length > MAX_MESSAGE ? `${text.slice(0, MAX_MESSAGE - 1)}…` : text;
}

function retryAfterMs(headers: Record<string, string> | undefined): number | undefined {
  if (!headers) return undefined;
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  const ms = Number(lower["retry-after-ms"]);
  if (Number.isFinite(ms) && lower["retry-after-ms"] !== undefined) return ms;
  const seconds = Number(lower["retry-after"]);
  if (Number.isFinite(seconds) && lower["retry-after"] !== undefined) return seconds * 1_000;
  return undefined;
}

function isQuota(error: APICallError): boolean {
  let body: unknown;
  try {
    body = JSON.parse(error.responseBody ?? "");
  } catch {
    body = undefined;
  }
  const detail = (body as { error?: { code?: unknown; type?: unknown } } | undefined)?.error;
  if (QUOTA_CODES.has(String(detail?.code)) || QUOTA_CODES.has(String(detail?.type))) return true;
  return QUOTA_TEXT.test(`${error.message} ${error.responseBody ?? ""}`);
}

function errorCode(error: unknown): string | undefined {
  const cause = error instanceof Error ? (error.cause as { code?: unknown } | undefined) : undefined;
  return typeof cause?.code === "string" ? cause.code : undefined;
}

/** Maps a thrown provider error to the retry policy's failure kinds. */
export function classifyError(error: unknown): ClassifiedError {
  if (APICallError.isInstance(error)) {
    const status = error.statusCode;
    const message = short(error.message);
    if (status === undefined) return { kind: "network", message };
    // The provider answered (and billed) but the SDK couldn't process the response.
    if (status < 400) return { kind: "invalid_response", message };
    if (status >= 400 && status < 500 && isQuota(error)) return { kind: "quota", message };
    if (status === 429) return { kind: "rate_limit", message, retryAfterMs: retryAfterMs(error.responseHeaders) };
    if (status >= 500) return { kind: "server", message, retryAfterMs: retryAfterMs(error.responseHeaders) };
    if (status === 408) return { kind: "network", message };
    return { kind: "client", message };
  }
  if (error instanceof Error) {
    if (error.name === "TimeoutError") return { kind: "timeout", message: "Timed out" };
    if (error.name === "AbortError") return { kind: "timeout", message: "Aborted" };
    if ((error instanceof TypeError && /fetch failed|network/i.test(error.message)) || NETWORK_CODES.has(errorCode(error) ?? "")) {
      return { kind: "network", message: short(error.message) };
    }
    return { kind: "invalid_response", message: short(error.message) };
  }
  return { kind: "invalid_response", message: "Unknown error" };
}
