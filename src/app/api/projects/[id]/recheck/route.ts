import { getRunContext } from "@/server/app-context";
import { errorResponse, withErrors } from "@/server/http";
import { startRecheck } from "@/server/runs/recheck";

export const runtime = "nodejs";

/** Re-check claims: a run over the latest run's stored answers (stages 3→7, no answer calls). 202 { runId }. */
export const POST = withErrors(async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const result = startRecheck(getRunContext(), id);
  if (!result.ok) return errorResponse(result.status, result.code, result.message);
  return Response.json({ runId: result.runId }, { status: 202 });
});
