import { promptRequestSchema } from "@/contract/prompts";
import { getRunContext } from "@/server/app-context";
import { errorResponse, invalidBody, readJsonBody, withErrors } from "@/server/http";
import { deletePrompt, editPrompt, getPromptImpact } from "@/server/projects/prompts";

export const runtime = "nodejs";

interface Params {
  params: Promise<{ id: string }>;
}

/** The prompt and what deleting it would remove (the delete confirm's counts). */
export const GET = withErrors(async function GET(_request: Request, { params }: Params): Promise<Response> {
  const { id } = await params;
  const impact = getPromptImpact(getRunContext().db, id);
  if (!impact) return errorResponse(404, "not_found", "Prompt not found.");
  return Response.json(impact);
});

/** Edit the text in place. 200 with the prompt; 409 when another prompt has that text. */
export const PATCH = withErrors(async function PATCH(request: Request, { params }: Params): Promise<Response> {
  const { id } = await params;
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = promptRequestSchema.safeParse(body.value);
  if (!parsed.success) return invalidBody(parsed.error);
  const result = editPrompt(getRunContext().db, id, parsed.data.text, new Date().toISOString());
  if (!result.ok) return errorResponse(result.status, result.code, result.message);
  return Response.json(result.prompt);
});

/** Delete with its answers and claims. 409 while a run is active. */
export const DELETE = withErrors(async function DELETE(_request: Request, { params }: Params): Promise<Response> {
  const { id } = await params;
  const result = deletePrompt(getRunContext().db, id, new Date().toISOString());
  if (!result.ok) return errorResponse(result.status, result.code, result.message);
  return Response.json({ deleted: result.deleted });
});
