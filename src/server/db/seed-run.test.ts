import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getClaims } from "@/server/read/claims";
import { getOverview } from "@/server/read/overview";
import { getPromptTable } from "@/server/read/prompt-table";
import { getProjectHeader } from "@/server/projects/projects";
import { type TestDb, seededTestDb } from "@/server/testing/helpers";
import { waitForRun } from "@/server/runs/registry";
import { startRecheck } from "@/server/runs/recheck";
import { runScenario, scenarioContext } from "@/server/testing/scenario";
import { type Db, migrateDatabase, openDatabase } from "./client";
import { answers, projects, runs, usage } from "./schema";
import { type SeedRun, exportSeedRun, importSeedRunIfEmpty, parseSeedRun } from "./seed-run";

let source: TestDb;
let target: { db: Db; close: () => void };

function emptyDb() {
  const dir = mkdtempSync(join(tmpdir(), "promptwatch-seed-"));
  const db = openDatabase(join(dir, "test.db"));
  migrateDatabase(db);
  return {
    db,
    close() {
      db.$client.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

beforeEach(() => {
  source = seededTestDb();
  target = emptyDb();
});
afterEach(() => {
  source.close();
  target.close();
});

/** A copy of a row with one key missing (not set to undefined: the key is absent, as in an older file). */
function without<T extends object>(row: T, key: keyof T): Partial<T> {
  return Object.fromEntries(Object.entries(row).filter(([k]) => k !== key)) as Partial<T>;
}

async function exported(): Promise<{ runId: string; seed: SeedRun }> {
  const runId = await runScenario(source.db, source.projectId);
  const result = exportSeedRun(source.db, runId, []);
  if (!result.ok) throw new Error(result.reason);
  // Through JSON and the schema, as the file is read on a fresh install.
  return { runId, seed: parseSeedRun(JSON.parse(JSON.stringify(result.seed))) };
}

describe("seed run export and import", () => {
  it("imports into an empty database and every tab shows the same run", async () => {
    const { seed } = await exported();
    expect(importSeedRunIfEmpty(target.db, () => seed)).toBe(true);

    const id = source.projectId;
    expect(getOverview(target.db, id)).toEqual(getOverview(source.db, id));
    expect(getClaims(target.db, id)).toEqual(getClaims(source.db, id));
    expect(getPromptTable(target.db, id, ["anthropic"])).toEqual(getPromptTable(source.db, id, ["anthropic"]));
  });

  it("tags the imported run as recorded and doesn't open on the stale banner", async () => {
    const { runId, seed } = await exported();
    importSeedRunIfEmpty(target.db, () => seed);
    const header = getProjectHeader(target.db, source.projectId);
    expect(header?.shownRun).toMatchObject({ id: runId, recordedAt: seed.recordedAt });
    expect(header?.stale).toBe(false);
  });

  it("does nothing, and doesn't read the seed, when the database already has a project", () => {
    expect(
      importSeedRunIfEmpty(source.db, () => {
        throw new Error("loaded the seed for a filled database");
      }),
    ).toBe(false);
  });

  it("exports and imports a Re-check run, whose answers point at another run", async () => {
    await runScenario(source.db, source.projectId);
    const started = startRecheck(scenarioContext(source.db), source.projectId);
    if (!started.ok) throw new Error(started.code);
    await waitForRun(started.runId);
    const result = exportSeedRun(source.db, started.runId, []);
    if (!result.ok) throw new Error(result.reason);
    expect(importSeedRunIfEmpty(target.db, () => result.seed)).toBe(true);
    expect(getClaims(target.db, source.projectId)).toEqual(getClaims(source.db, source.projectId));
  });

  it("writes nothing when a row fails on import", async () => {
    const { seed } = await exported();
    const broken = { ...seed, tables: { ...seed.tables, claims: seed.tables.claims.map((c, i) => (i === 0 ? { ...c, answerId: "missing" } : c)) } };
    expect(() => importSeedRunIfEmpty(target.db, () => broken)).toThrow();
    expect(target.db.select().from(projects).all()).toEqual([]);
  });

  it("refuses to export a run that didn't succeed", async () => {
    const runId = await runScenario(source.db, source.projectId);
    source.db.update(runs).set({ status: "failed" }).where(eq(runs.id, runId)).run();
    expect(exportSeedRun(source.db, runId, [])).toMatchObject({ ok: false, reason: expect.stringContaining("not succeeded") as unknown });
  });

  it("refuses to export a run that isn't the project's latest succeeded run", async () => {
    const first = await runScenario(source.db, source.projectId);
    await runScenario(source.db, source.projectId);
    expect(exportSeedRun(source.db, first, [])).toMatchObject({ ok: false, reason: expect.stringContaining("latest succeeded") as unknown });
  });

  it("refuses to export a run whose stored text looks like an API key", async () => {
    const runId = await runScenario(source.db, source.projectId);
    source.db.update(answers).set({ rawResponse: '{"echo":"sk-ant-api03-AbCdEf0123456789ghIJklMNop"}' }).where(eq(answers.runId, runId)).run();
    const result = exportSeedRun(source.db, runId, []);
    expect(result).toEqual({ ok: false, reason: expect.stringContaining("looks like an API key") as unknown });
  });

  it("refuses to export a run the import would reject (a fractional latency in an INTEGER column)", async () => {
    const runId = await runScenario(source.db, source.projectId);
    source.db.update(usage).set({ latencyMs: 3567.21 }).where(eq(usage.runId, runId)).run();
    expect(exportSeedRun(source.db, runId, [])).toMatchObject({ ok: false, reason: expect.stringContaining("usage") as unknown });
  });

  it("refuses to export a run made before the project's settings changed", async () => {
    const runId = await runScenario(source.db, source.projectId);
    source.db.update(projects).set({ configChangedAt: "2099-01-01T00:00:00.000Z" }).where(eq(projects.id, source.projectId)).run();
    expect(exportSeedRun(source.db, runId, [])).toMatchObject({ ok: false, reason: expect.stringContaining("settings changed") as unknown });
  });

  it("rejects a seed file with a column the schema doesn't have", async () => {
    const { seed } = await exported();
    const tampered = { ...seed, tables: { ...seed.tables, runs: seed.tables.runs.map((r) => ({ ...r, extra: 1 })) } };
    expect(() => parseSeedRun(tampered)).toThrow();
  });

  it("accepts a seed file missing a nullable column (exported before a migration added it)", async () => {
    const { seed } = await exported();
    const older = { ...seed, tables: { ...seed.tables, runs: seed.tables.runs.map((r) => without(r, "errorMessage")) } };
    expect(() => parseSeedRun(older)).not.toThrow();
  });

  it("rejects a seed row without its id", async () => {
    const { seed } = await exported();
    const tampered = { ...seed, tables: { ...seed.tables, claims: seed.tables.claims.map((c) => without(c, "id")) } };
    expect(() => parseSeedRun(tampered)).toThrow();
  });

  it("rejects a seed file with a value outside a column's enum", async () => {
    const { seed } = await exported();
    const tampered = { ...seed, tables: { ...seed.tables, answers: seed.tables.answers.map((a) => ({ ...a, provider: "gemini" })) } };
    expect(() => parseSeedRun(tampered)).toThrow();
  });
});
