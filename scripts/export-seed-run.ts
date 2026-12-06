/**
 * Writes one finished run and its project to seed/run-<date>.json, the recorded run a fresh install shows
 * without keys. Refuses an unfinished or stale run, and any file in which a value looks like an API key.
 * Run: npx tsx --conditions=react-server --env-file-if-exists=.env.local scripts/export-seed-run.ts <db path> [runId]
 * e.g. data/demo-2026-12-06.db from scripts/record-demo-run.ts. Without a runId: the latest succeeded run
 * of the only project.
 */
import { existsSync, writeFileSync } from "node:fs";
import { openDatabase } from "@/server/db/client";
import { projects } from "@/server/db/schema";
import { exportSeedRun } from "@/server/db/seed-run";
import { env } from "@/server/env";
import { latestSucceededRun } from "@/server/runs/latest";

const path = process.argv[2];
if (!path || !existsSync(path)) throw new Error("pass the database file to export from, e.g. data/demo-2026-12-06.db");
const db = openDatabase(path);
let runId = process.argv[3];
if (!runId) {
  const all = db.select({ id: projects.id }).from(projects).all();
  const only = all[0];
  if (all.length !== 1 || !only) throw new Error(`expected one project, found ${all.length}; pass a run id`);
  runId = latestSucceededRun(db, only.id)?.id;
  if (!runId) throw new Error("no succeeded run to export");
}

const secrets = [env.ANTHROPIC_API_KEY, env.OPENAI_API_KEY, env.PERPLEXITY_API_KEY].filter((k): k is string => !!k);
const result = exportSeedRun(db, runId, secrets);
if (!result.ok) throw new Error(`not exported: ${result.reason}`);

const file = `seed/run-${result.seed.recordedAt.slice(0, 10)}.json`;
writeFileSync(file, `${JSON.stringify(result.seed, null, 1)}\n`);
const t = result.seed.tables;
console.log(`${file}: run ${runId}, ${t.answers.length} answers, ${t.claimGroups.length} claim groups, ${t.snapshots.length} pages, ${t.usage.length} usage rows`);
db.$client.close();
