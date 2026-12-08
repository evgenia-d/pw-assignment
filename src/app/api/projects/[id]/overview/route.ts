import { getDb } from "@/server/db/client";
import { errorResponse, withErrors } from "@/server/http";
import { getOverview } from "@/server/read/overview";

export const runtime = "nodejs";

/** The Overview tab's one call: the latest succeeded run's visibility, both toggle positions. */
export const GET = withErrors(async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const overview = getOverview(getDb(), id);
  if (!overview) return errorResponse(404, "not_found", "Project not found.");
  return Response.json(overview);
});
