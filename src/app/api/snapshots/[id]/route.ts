import { getSnapshot } from "@/server/claims";
import { getDb } from "@/server/db/client";
import { errorResponse } from "@/server/http";

export const runtime = "nodejs";

/** A stored page's text with its verified quotes (the Snapshot dialog). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const snapshot = getSnapshot(getDb(), id);
  if (!snapshot) return errorResponse(404, "not_found", "Snapshot not found.");
  return Response.json(snapshot);
}
