import "server-only";
import type { ErrorBody, ErrorCode } from "@/contract/run";
import { errorDetail, log } from "./log";

/** The one error shape: `{ error: { code, message } }`. Never a stack trace or a provider body. */
export function errorResponse(status: 400 | 403 | 404 | 409 | 500, code: ErrorCode, message: string): Response {
  const body: ErrorBody = { error: { code, message } };
  return Response.json(body, { status });
}

/** Request bodies are small forms (a prompt, the settings); anything bigger is refused unparsed. */
const MAX_BODY_BYTES = 1_000_000;

/**
 * Wraps a route handler so anything it throws (a busy database, a bug) still answers with the one error
 * shape: a 500 with a fixed message. The error's own text goes to the log only (it can hold SQL params).
 */
export function withErrors<A extends unknown[]>(handler: (...args: A) => Response | Promise<Response>): (...args: A) => Promise<Response> {
  return async (...args) => {
    try {
      return await handler(...args);
    } catch (error) {
      log("error", "api.unhandled", { detail: errorDetail(error) });
      return errorResponse(500, "internal", "Something went wrong. Try again.");
    }
  };
}

/**
 * Reads a JSON body; an empty body is `{}`. Not ok, with the 400 to return, when the body is over 1 MB
 * (counted in bytes while it streams in, so a body without a Content-Length is never held whole) or isn't JSON.
 */
export async function readJsonBody(request: Request): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  const tooLarge = { ok: false as const, response: errorResponse(400, "invalid_body", "Request body is too large.") };
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return tooLarge;
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (request.body) {
    const reader = request.body.getReader();
    for (let r = await reader.read(); !r.done; r = await reader.read()) {
      size += r.value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        return tooLarge;
      }
      chunks.push(r.value);
    }
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (text.trim() === "") return { ok: true, value: {} };
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, response: errorResponse(400, "invalid_body", "Expected a JSON body.") };
  }
}

/** 400 for a body that failed its schema: the first issue, with its field path, e.g. "competitors.1.name: Enter a name." */
export function invalidBody(error: { issues: readonly { path: readonly PropertyKey[]; message: string }[] }): Response {
  const issue = error.issues[0];
  const path = issue?.path.map(String).join(".") ?? "";
  return errorResponse(400, "invalid_body", issue ? (path ? `${path}: ${issue.message}` : issue.message) : "Invalid request body.");
}
