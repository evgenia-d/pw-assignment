import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { errorBodySchema, startRunResponseSchema } from "@/contract/run";
import type { RunContext } from "@/server/runs/context";
import { waitForRun } from "@/server/runs/registry";
import { startRun } from "@/server/runs/runner";
import { type TestDb, answer, fakeProvider, seededTestDb, testContext } from "@/server/testing/helpers";
import { POST } from "./route";

const g = globalThis as typeof globalThis & { __promptwatchRunContext?: RunContext };
let t: TestDb;
let ctx: RunContext;

beforeEach(() => {
  t = seededTestDb();
  ctx = testContext(t.db, [fakeProvider("anthropic", () => answer("Linear costs $10."))]);
  g.__promptwatchRunContext = ctx;
});
afterEach(() => {
  delete g.__promptwatchRunContext;
  t.close();
});

const post = (projectId: string) =>
  POST(new Request(`http://localhost/api/projects/${projectId}/recheck`, { method: "POST" }), { params: Promise.resolve({ id: projectId }) });

async function finishedRun() {
  const started = startRun(ctx, t.projectId);
  if (!started.ok) throw new Error(started.code);
  await waitForRun(started.runId);
}

describe("POST /api/projects/:id/recheck", () => {
  it("starts a Re-check and returns 202 with its run id", async () => {
    await finishedRun();
    const res = await post(t.projectId);
    expect(res.status).toBe(202);
    await waitForRun(startRunResponseSchema.parse(await res.json()).runId);
  });

  it("returns 404 for an unknown project", async () => {
    const res = await post("unknown");
    expect(res.status).toBe(404);
    expect(errorBodySchema.parse(await res.json()).error.code).toBe("not_found");
  });

  it("returns 400 no_run before the project's first finished run", async () => {
    const res = await post(t.projectId);
    expect(res.status).toBe(400);
    expect(errorBodySchema.parse(await res.json()).error.code).toBe("no_run");
  });

  it("returns 409 while a run is active", async () => {
    await finishedRun();
    const active = startRun(ctx, t.projectId);
    const res = await post(t.projectId);
    expect(res.status).toBe(409);
    expect(errorBodySchema.parse(await res.json()).error.code).toBe("run_active");
    if (active.ok) await waitForRun(active.runId);
  });
});
