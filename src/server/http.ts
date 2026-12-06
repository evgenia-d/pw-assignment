import "server-only";
import type { ErrorBody } from "@/contract/run";

/** The one error shape: `{ error: { code, message } }`. Never a stack trace or a provider body. */
export function errorResponse(status: 400 | 403 | 404 | 409 | 500, code: string, message: string): Response {
  const body: ErrorBody = { error: { code, message } };
  return Response.json(body, { status });
}

/** Reads a JSON body; an empty body is `{}`. Returns undefined when the body isn't JSON. */
export async function readJsonBody(request: Request): Promise<{ ok: true; value: unknown } | { ok: false }> {
  const text = await request.text();
  if (text.trim() === "") return { ok: true, value: {} };
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

/** 400 for a body that failed its schema: the first issue, with its field path, e.g. "competitors.1.name: Enter a name." */
export function invalidBody(error: { issues: readonly { path: readonly PropertyKey[]; message: string }[] }): Response {
  const issue = error.issues[0];
  const path = issue?.path.map(String).join(".") ?? "";
  return errorResponse(400, "invalid_body", issue ? (path ? `${path}: ${issue.message}` : issue.message) : "Invalid request body.");
}
