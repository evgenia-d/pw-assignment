import { getRunContext } from "@/server/app-context";
import { errorResponse, withErrors } from "@/server/http";
import { getRunStatus } from "@/server/runs/status";

export const runtime = "nodejs";

/** Run status, stage and answer counts; polled ~2s while a run is active. */
export const GET = withErrors(async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const status = getRunStatus(getRunContext().db, id);
  if (!status) return errorResponse(404, "not_found", "Run not found.");
  return Response.json(status);
});
