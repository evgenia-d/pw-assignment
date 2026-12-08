import { promptRequestSchema } from "@/contract/prompts";
import { getRunContext } from "@/server/app-context";
import { errorResponse, invalidBody, readJsonBody, withErrors } from "@/server/http";
import { getPromptTable } from "@/server/read/prompt-table";
import { addPrompt } from "@/server/projects/prompts";

export const runtime = "nodejs";

interface Params {
  params: Promise<{ id: string }>;
}

/** The Prompts tab's one call: every prompt with its answers in the latest succeeded run. */
export const GET = withErrors(async function GET(_request: Request, { params }: Params): Promise<Response> {
  const { id } = await params;
  const ctx = getRunContext();
  const table = getPromptTable(ctx.db, id, ctx.providers.map((p) => p.provider));
  if (!table) return errorResponse(404, "not_found", "Project not found.");
  return Response.json(table);
});

/** Add a prompt. 201 with the prompt; 409 when the project already has it. */
export const POST = withErrors(async function POST(request: Request, { params }: Params): Promise<Response> {
  const { id } = await params;
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = promptRequestSchema.safeParse(body.value);
  if (!parsed.success) return invalidBody(parsed.error);
  const result = addPrompt(getRunContext().db, id, parsed.data.text, new Date().toISOString());
  if (!result.ok) return errorResponse(result.status, result.code, result.message);
  return Response.json(result.prompt, { status: 201 });
});
