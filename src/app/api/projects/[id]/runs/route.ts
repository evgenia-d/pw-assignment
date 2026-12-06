import { startRunRequestSchema } from "@/contract/run";
import { getRunContext } from "@/server/app-context";
import { errorResponse, readJsonBody } from "@/server/http";
import { startRun } from "@/server/runs/runner";

export const runtime = "nodejs";

/** Run now: creates the run and starts it in the background. 202 { runId }. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const body = await readJsonBody(request);
  const parsed = body.ok ? startRunRequestSchema.safeParse(body.value) : undefined;
  if (!parsed?.success) {
    return errorResponse(400, "invalid_body", "Expected an empty body or { \"trigger\": \"run\" }.");
  }
  const result = startRun(getRunContext(), id, parsed.data.trigger);
  if (!result.ok) return errorResponse(result.status, result.code, result.message);
  return Response.json({ runId: result.runId }, { status: 202 });
}
