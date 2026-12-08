import { getSnapshot } from "@/server/read/claims";
import { getDb } from "@/server/db/client";
import { errorResponse, withErrors } from "@/server/http";

export const runtime = "nodejs";

/** A stored page's text with its verified quotes (the Snapshot dialog). */
export const GET = withErrors(async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const snapshot = getSnapshot(getDb(), id);
  if (!snapshot) return errorResponse(404, "not_found", "Snapshot not found.");
  return Response.json(snapshot);
});
