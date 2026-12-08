import { getClaims } from "@/server/read/claims";
import { getDb } from "@/server/db/client";
import { errorResponse, withErrors } from "@/server/http";

export const runtime = "nodejs";

/** The Claims tab's one call: the latest succeeded run's claim groups with sources, quotes and mentions. */
export const GET = withErrors(async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const claims = getClaims(getDb(), id);
  if (!claims) return errorResponse(404, "not_found", "Project not found.");
  return Response.json(claims);
});
