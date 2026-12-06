import { getRunContext } from "@/server/app-context";
import { getAnswerDetail } from "@/server/answer-detail";
import { errorResponse } from "@/server/http";

export const runtime = "nodejs";

/** One answer for the overlay: text, brand positions, claims by status, citations. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const detail = getAnswerDetail(getRunContext().db, id);
  if (!detail) return errorResponse(404, "not_found", "Answer not found.");
  return Response.json(detail);
}
