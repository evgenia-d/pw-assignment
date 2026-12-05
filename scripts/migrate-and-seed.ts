/**
 * `npm run db:setup` (runs before `dev` and `start`): applies pending migrations, then seeds the
 * Linear project if the database is empty. Safe to run on every start.
 */
import { readFileSync } from "node:fs";
import { getDb, migrateDatabase } from "@/server/db/client";
import { parseSeedConfig, seedIfEmpty } from "@/server/db/seed";
import { env } from "@/server/env";

const db = getDb();
migrateDatabase(db);
const config = parseSeedConfig(JSON.parse(readFileSync("seed/linear-config.json", "utf8")));
const seeded = seedIfEmpty(db, config, new Date().toISOString());
console.log(`db:setup ${env.DATABASE_PATH}: migrations applied; ${seeded ? "seeded the Linear project" : "already seeded"}`);
db.$client.close();
