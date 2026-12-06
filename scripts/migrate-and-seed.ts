/**
 * `npm run db:setup` (runs before `dev` and `start`): applies pending migrations, then fills an empty
 * database: with the recorded run (newest seed/run-*.json, project included) when there is one, else with
 * the Linear project config alone. Safe to run on every start.
 */
import { readFileSync, readdirSync } from "node:fs";
import { getDb, migrateDatabase } from "@/server/db/client";
import { parseSeedConfig, seedIfEmpty } from "@/server/db/seed";
import { importSeedRunIfEmpty, parseSeedRun } from "@/server/db/seed-run";
import { env } from "@/server/env";

const db = getDb();
migrateDatabase(db);

// run-YYYY-MM-DD.json names sort by date.
const runFile = readdirSync("seed")
  .filter((f) => /^run-\d{4}-\d{2}-\d{2}\.json$/.test(f))
  .sort()
  .at(-1);

let result: string;
if (runFile) {
  const imported = importSeedRunIfEmpty(db, () => parseSeedRun(JSON.parse(readFileSync(`seed/${runFile}`, "utf8"))));
  result = imported ? `imported the recorded run ${runFile}` : "already seeded";
} else {
  const config = parseSeedConfig(JSON.parse(readFileSync("seed/linear-config.json", "utf8")));
  result = seedIfEmpty(db, config, new Date().toISOString()) ? "seeded the Linear project" : "already seeded";
}
console.log(`db:setup ${env.DATABASE_PATH}: migrations applied; ${result}`);
db.$client.close();
