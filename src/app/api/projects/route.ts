import { createProjectRequestSchema } from "@/contract/project";
import { getDb } from "@/server/db/client";
import { errorResponse, invalidBody, readJsonBody } from "@/server/http";
import { createProject, listProjects } from "@/server/projects/projects";

export const runtime = "nodejs";

export function GET(): Response {
  return Response.json(listProjects(getDb()));
}

/** Create a project (R1). 201 { id }. */
export async function POST(request: Request): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return errorResponse(400, "invalid_body", "Expected a JSON body.");
  const parsed = createProjectRequestSchema.safeParse(body.value);
  if (!parsed.success) return invalidBody(parsed.error);
  return Response.json(createProject(getDb(), parsed.data, new Date().toISOString()), { status: 201 });
}
