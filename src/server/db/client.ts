import "server-only";
import { mkdirSync } from "node:fs";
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
  migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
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
