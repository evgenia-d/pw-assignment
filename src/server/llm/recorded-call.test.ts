import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { runs, usage } from "@/server/db/schema";
import { NOW, type TestDb, httpError, seededTestDb, testContext } from "@/server/testing/helpers";
import type { UsageTarget } from "@/server/usage";
import { callRecorded } from "./recorded-call";

let t: TestDb;
let target: UsageTarget;
beforeEach(() => {
  t = seededTestDb();
  const run = t.db.insert(runs).values({ projectId: t.projectId, trigger: "run", status: "running", modelConfig: "{}", createdAt: NOW }).returning({ id: runs.id }).get();
  target = { runId: run.id, step: "extract", provider: "anthropic", modelId: "claude-sonnet-5-5" };
});
afterEach(() => {
  t.close();
});

// Sonnet: 1,000 in × $2/MTok + 100 out × $10/MTok = 2,000 + 1,000 micro-dollars.
const tokens = { inputTokens: 1_000, outputTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0, searches: 0 };
const COST = 3_000;
const schema = z.object({ claims: z.array(z.string()) });

/** Attempts that return the given outputs (or throw the given errors) in order. */
function scripted(outputs: unknown[]) {
  let n = 0;
  const attempt = () => {
    const next = outputs[n++];
    return next instanceof Error ? Promise.reject(next) : Promise.resolve({ value: next, usage: tokens });
  };
  return { attempt, calls: () => n };
}

const usageRows = () => t.db.select().from(usage).where(eq(usage.runId, target.runId)).all();

describe("callRecorded", () => {
  it("writes one usage row per attempt and returns the summed cost", async () => {
    const s = scripted([httpError(429), "answer"]);
    const result = await callRecorded(testContext(t.db, []), target, { attempt: s.attempt, timeoutMs: 1_000 });
    expect(result).toMatchObject({ ok: true, value: "answer", retries: 1, costMicros: COST });
    expect(usageRows().map((u) => [u.ok, u.costMicros])).toEqual([
      [false, 0],
      [true, COST],
    ]);
  });

  it("returns output that matches the schema, parsed", async () => {
    const s = scripted([{ claims: ["Linear costs $10"] }]);
    const result = await callRecorded(testContext(t.db, []), target, { attempt: s.attempt, timeoutMs: 1_000, schema });
    expect(result).toMatchObject({ ok: true, value: { claims: ["Linear costs $10"] }, retries: 0 });
  });

  it("retries output that doesn't match the schema once, and counts the retry", async () => {
    const s = scripted([{ claims: "not a list" }, { claims: ["ok"] }]);
    const result = await callRecorded(testContext(t.db, []), target, { attempt: s.attempt, timeoutMs: 1_000, schema });
    expect(result).toMatchObject({ ok: true, value: { claims: ["ok"] }, retries: 1, costMicros: 2 * COST });
    expect(s.calls()).toBe(2);
  });

  it("fails as invalid_response after a second invalid output, with both attempts billed", async () => {
    const s = scripted([{ wrong: 1 }, { wrong: 2 }, { claims: [] }]);
    const result = await callRecorded(testContext(t.db, []), target, { attempt: s.attempt, timeoutMs: 1_000, schema });
    expect(result).toMatchObject({ ok: false, kind: "invalid_response", costMicros: 2 * COST });
    expect(s.calls()).toBe(2);
    expect(usageRows()).toHaveLength(2);
  });

  it("returns a provider failure without a schema retry", async () => {
    const s = scripted([httpError(400), { claims: [] }]);
    const result = await callRecorded(testContext(t.db, []), target, { attempt: s.attempt, timeoutMs: 1_000, schema });
    expect(result).toMatchObject({ ok: false, kind: "client", retries: 0 });
    expect(s.calls()).toBe(1);
  });
});
