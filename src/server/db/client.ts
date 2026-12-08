import "server-only";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import Database from "better-sqlite3";
import { type BetterSQLite3Database, drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { env } from "../env";
import * as schema from "./schema";

export type Db = BetterSQLite3Database<typeof schema> & { $client: Database.Database };
/** What a `transaction` callback receives; same query API as `Db`. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const MIGRATIONS_FOLDER = join(process.cwd(), "drizzle");

/**
 * Opens a SQLite file with the pragmas every connection needs:
 * WAL (readers don't block the writer), foreign keys (SQLite ignores cascades without it),
 * and a 5s busy timeout instead of failing at once with SQLITE_BUSY.
 */
export function openDatabase(path: string): Db {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const sqlite = new Database(path);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  return drizzle({ client: sqlite, schema });
}

/** Applies the drizzle-kit migrations in `drizzle/` that haven't run yet. */
export function migrateDatabase(db: Db): void {
  migrateFrom(db, MIGRATIONS_FOLDER);
}

/**
 * Applies the migrations in `folder` with foreign keys off. drizzle-kit changes a CHECK by rebuilding the
 * table (create a copy, copy rows, drop the old one, rename). Its own `PRAGMA foreign_keys=OFF` does nothing
 * inside the migration transaction, so with keys on, dropping the old table would cascade-delete every
 * child row (a rebuilt `runs` empties answers, claims and usage). Keys are checked once it's done; drizzle
 * has committed by then, so a file database that already had data is copied first, and the error names the
 * copy to restore.
 */
export function migrateFrom(db: Db, folder: string): void {
  const backup = backupBeforeMigrating(db, folder);
  db.$client.pragma("foreign_keys = OFF");
  try {
    migrate(db, { migrationsFolder: folder });
  } finally {
    db.$client.pragma("foreign_keys = ON");
  }
  const broken = db.$client.pragma("foreign_key_check") as unknown[];
  if (broken.length > 0) {
    const restore = backup === null ? "" : `; the database as it was before is at ${backup}`;
    throw new Error(`migrations left ${String(broken.length)} rows with a broken foreign key${restore}`);
  }
}

/**
 * Copies a file database that has applied migrations and has more pending, to `<file>.before-migration-<n>`
 * (n = migrations applied). Returns its path, or null when there is nothing to protect (in-memory, new or
 * up to date). An existing copy for the same n is kept: it is the state before the first attempt.
 */
function backupBeforeMigrating(db: Db, folder: string): string | null {
  const client = db.$client;
  if (client.memory) return null;
  const journal = JSON.parse(readFileSync(join(folder, "meta", "_journal.json"), "utf8")) as { entries: unknown[] };
  const tracked = client.prepare("select 1 from sqlite_master where type = 'table' and name = '__drizzle_migrations'").get() !== undefined;
  const applied = tracked ? (client.prepare("select count(*) as n from __drizzle_migrations").get() as { n: number }).n : 0;
  if (applied === 0 || applied >= journal.entries.length) return null;
  const backup = `${client.name}.before-migration-${String(applied)}`;
  if (!existsSync(backup)) client.prepare("vacuum into ?").run(backup);
  return backup;
}

/**
 * Runs `fn` in one transaction started with BEGIN IMMEDIATE, so it takes the write lock up front:
 * a transaction that reads and then writes can't fail half-way with SQLITE_BUSY.
 * better-sqlite3 is synchronous, so `fn` must not be async; a returned promise is rejected
 * (the transaction would commit before the awaited work ran).
 */
export function transaction<T>(db: Db, fn: (tx: Tx) => T): T {
  return db.transaction(
    (tx) => {
      const result = fn(tx);
      if (result instanceof Promise) {
        throw new TypeError("transaction callback must be synchronous (better-sqlite3)");
      }
      return result;
    },
    { behavior: "immediate" },
  );
}

const globalForDb = globalThis as typeof globalThis & { __promptwatchDb?: Db };

/**
 * The process-wide connection, kept on `globalThis` so dev hot reload reuses it
 * instead of opening a second one. Migrations are applied by `npm run db:setup`, not here.
 */
export function getDb(): Db {
  globalForDb.__promptwatchDb ??= openDatabase(env.DATABASE_PATH);
  return globalForDb.__promptwatchDb;
}
