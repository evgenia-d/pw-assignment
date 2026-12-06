/**
 * Records the demo run: a fresh database seeded with the Linear config, then one Run now on the demo-tier
 * answer models (Claude and GPT; Perplexity is left out while its prices are unknown, or every total would
 * read "unknown"). Real API calls, ~$8–10. Afterwards: scripts/export-seed-run.ts <same db path>.
 * Run: npx tsx --conditions=react-server --env-file=.env.local scripts/record-demo-run.ts data/demo-<date>.db
 */
import { existsSync, readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { eq } from "drizzle-orm";
import { costByStage } from "@/domain/cost";
import { modelsFor } from "@/server/config/models";
import { migrateDatabase, openDatabase } from "@/server/db/client";
import { claimGroups, projects, runs, usage } from "@/server/db/schema";
import { parseSeedConfig, seedIfEmpty } from "@/server/db/seed";
import { env } from "@/server/env";
import { createLivePageFetcher } from "@/server/fetch/fetch-page";
import { createAnthropicCheckLlm } from "@/server/llm/check-model";
import { DEFAULT_STAGES } from "@/server/pipeline";
import { createAnswerProviders } from "@/server/providers";
import { waitForRun } from "@/server/runs/registry";
import { startRun } from "@/server/runs/runner";

const path = process.argv[2];
if (!path) throw new Error("pass a new database path, e.g. data/demo-2026-12-06.db");
if (existsSync(path)) throw new Error(`${path} exists; pass a new path`);

const db = openDatabase(path);
migrateDatabase(db);
seedIfEmpty(db, parseSeedConfig(JSON.parse(readFileSync("seed/linear-config.json", "utf8"))), new Date().toISOString());
const project = db.select({ id: projects.id }).from(projects).get();
if (!project) throw new Error("seed failed");

const started = startRun(
  {
    db,
    providers: createAnswerProviders(env, modelsFor("demo")).filter((p) => p.provider !== "perplexity"),
    tier: "demo",
    checkLlm: createAnthropicCheckLlm(env.ANTHROPIC_API_KEY),
    openPageFetcher: createLivePageFetcher,
    now: () => new Date().toISOString(),
    clock: () => performance.now(),
    sleep: (ms) => sleep(ms),
    answerTimeoutMs: 120_000,
    stages: DEFAULT_STAGES,
  },
  project.id,
);
if (!started.ok) throw new Error(started.code);

const t0 = Date.now();
const timer = setInterval(() => {
  const r = db.select({ stage: runs.stage }).from(runs).where(eq(runs.id, started.runId)).get();
  console.log(`… ${Math.round((Date.now() - t0) / 1000)}s stage ${r?.stage ?? "?"}`);
}, 20_000);
await waitForRun(started.runId);
clearInterval(timer);

const run = db.select().from(runs).where(eq(runs.id, started.runId)).get();
const checked = db.select({ checkStatus: claimGroups.checkStatus }).from(claimGroups).where(eq(claimGroups.runId, started.runId)).all().filter((g) => g.checkStatus === "checked").length;
const rows = db.select({ step: usage.step, costMicros: usage.costMicros }).from(usage).where(eq(usage.runId, started.runId)).all();
console.log(`run ${started.runId}: ${run?.status ?? "?"}${run?.errorMessage ? ` (${run.errorMessage})` : ""} in ${Math.round((Date.now() - t0) / 1000)}s`);
console.log("cost by stage (micro-$):", costByStage(rows, checked));
db.$client.close();
