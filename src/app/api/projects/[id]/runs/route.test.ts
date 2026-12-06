import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { errorBodySchema, runStatusResponseSchema, startRunResponseSchema } from "@/contract/run";
import { DEFAULT_STAGES } from "@/server/pipeline";
import type { RunContext } from "@/server/runs/context";
import { waitForRun } from "@/server/runs/registry";
import { type TestDb, answer, fakeProvider, seededTestDb, testContext } from "@/server/testing/helpers";
import { GET } from "../../../runs/[id]/route";
import { POST } from "./route";

const g = globalThis as typeof globalThis & { __promptwatchRunContext?: RunContext };
let t: TestDb;

beforeEach(() => {
  t = seededTestDb();
  g.__promptwatchRunContext = testContext(t.db, [fakeProvider("anthropic", () => answer("Linear costs $10."))]);
});
afterEach(() => {
  delete g.__promptwatchRunContext;
  t.close();
});

const post = (projectId: string, body?: string) =>
  POST(new Request(`http://localhost/api/projects/${projectId}/runs`, { method: "POST", body }), { params: Promise.resolve({ id: projectId }) });
const get = (runId: string) => GET(new Request(`http://localhost/api/runs/${runId}`), { params: Promise.resolve({ id: runId }) });

describe("POST /api/projects/:id/runs", () => {
  it("starts a run and returns 202 with its id", async () => {
    const res = await post(t.projectId);
    expect(res.status).toBe(202);
    const { runId } = startRunResponseSchema.parse(await res.json());
    await waitForRun(runId);
  });

  it("returns 404 for an unknown project", async () => {
    const res = await post("unknown");
    expect(res.status).toBe(404);
    expect(errorBodySchema.parse(await res.json()).error.code).toBe("not_found");
  });

  it("returns 409 for a second run while one is active", async () => {
    const first = startRunResponseSchema.parse(await (await post(t.projectId)).json());
    const second = await post(t.projectId);
    expect(second.status).toBe(409);
    expect(errorBodySchema.parse(await second.json()).error.code).toBe("run_active");
    await waitForRun(first.runId);
  });

  it("returns 400 for a body that isn't JSON", async () => {
    expect((await post(t.projectId, "{not json")).status).toBe(400);
  });

  it("returns 400 for unknown fields", async () => {
    expect((await post(t.projectId, JSON.stringify({ trigger: "recheck" }))).status).toBe(400);
  });
});

describe("GET /api/runs/:id", () => {
  it("returns status, stage and answer counts", async () => {
    const { runId } = startRunResponseSchema.parse(await (await post(t.projectId)).json());
    await waitForRun(runId);
    const body = runStatusResponseSchema.parse(await (await get(runId)).json());
    // A finished run ends on the pipeline's last stage.
    expect(body.run).toMatchObject({ id: runId, status: "succeeded", stage: DEFAULT_STAGES.at(-1)?.name });
    expect(body.answers).toEqual({ total: 8, byStatus: { queued: 0, running: 0, succeeded: 8, failed: 0, interrupted: 0 } });
  });

  it("returns every cell of the run with its prompt, model and status (live Prompts cells)", async () => {
    const { runId } = startRunResponseSchema.parse(await (await post(t.projectId)).json());
    await waitForRun(runId);
    const body = runStatusResponseSchema.parse(await (await get(runId)).json());
    expect(body.cells).toHaveLength(8);
    expect(new Set(body.cells.map((c) => c.promptId)).size).toBe(8);
    expect(body.cells[0]).toMatchObject({ provider: "anthropic", modelId: "claude-haiku-5-5", status: "succeeded", errorType: null });
    expect(body.cells[0]?.startedAt).toBeTruthy();
  });

  it("returns 404 for an unknown run", async () => {
    expect((await get("unknown")).status).toBe(404);
  });
});
