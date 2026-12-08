import { createProjectRequestSchema } from "@/contract/project";
import { getDb } from "@/server/db/client";
import { invalidBody, readJsonBody, withErrors } from "@/server/http";
import { createProject, listProjects } from "@/server/projects/projects";

export const runtime = "nodejs";

export const GET = withErrors(function GET(): Response {
  return Response.json(listProjects(getDb()));
});

/** Create a project (R1). 201 { id }. */
export const POST = withErrors(async function POST(request: Request): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = createProjectRequestSchema.safeParse(body.value);
  if (!parsed.success) return invalidBody(parsed.error);
  return Response.json(createProject(getDb(), parsed.data, new Date().toISOString()), { status: 201 });
});
