import { updateSettingsRequestSchema } from "@/contract/project";
import { getDb } from "@/server/db/client";
import { errorResponse, invalidBody, readJsonBody, withErrors } from "@/server/http";
import { getSettings, updateSettings } from "@/server/projects/settings";

export const runtime = "nodejs";

interface Params {
  params: Promise<{ id: string }>;
}

/** The project's settings: brand and other names, competitors, pages to check. */
export const GET = withErrors(async function GET(_request: Request, { params }: Params): Promise<Response> {
  const { id } = await params;
  const settings = getSettings(getDb(), id);
  if (!settings) return errorResponse(404, "not_found", "Project not found.");
  return Response.json(settings);
});

/** Replace the settings. 200 with the stored settings; 409 while a run is active. */
export const PUT = withErrors(async function PUT(request: Request, { params }: Params): Promise<Response> {
  const { id } = await params;
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = updateSettingsRequestSchema.safeParse(body.value);
  if (!parsed.success) return invalidBody(parsed.error);
  const result = updateSettings(getDb(), id, parsed.data, new Date().toISOString());
  if (!result.ok) return errorResponse(result.status, result.code, result.message);
  return Response.json(result.settings);
});
