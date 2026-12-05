import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Db, migrateDatabase, openDatabase, transaction } from "./client";
import { projects } from "./schema";

const NOW = "2026-12-05T12:00:00.000Z";
const project = { name: "Linear", websiteUrl: "https://linear.app", domain: "linear.app", createdAt: NOW, configChangedAt: NOW };

let dir: string;
let path: string;
let db: Db;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "promptwatch-client-"));
  path = join(dir, "test.db");
  db = openDatabase(path);
  migrateDatabase(db);
});

afterEach(() => {
  db.$client.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("openDatabase", () => {
  it("sets WAL, foreign keys and a 5s busy timeout", () => {
    const pragma = (name: string): unknown => db.$client.pragma(name, { simple: true });

    expect(pragma("journal_mode")).toBe("wal");
    expect(pragma("foreign_keys")).toBe(1);
    expect(pragma("busy_timeout")).toBe(5000);
  });
});

describe("transaction", () => {
  it("rolls back every write when the callback throws", () => {
    expect(() =>
      transaction(db, (tx) => {
        tx.insert(projects).values(project).run();
        throw new Error("boom");
      }),
    ).toThrow("boom");

    expect(db.select().from(projects).all()).toHaveLength(0);
  });

  it("takes the write lock before the first write (BEGIN IMMEDIATE)", () => {
    const other = new Database(path);
    other.pragma("busy_timeout = 0");
    try {
      transaction(db, () => {
        // Nothing written yet: only an IMMEDIATE transaction already holds the lock here.
        expect(() => other.exec("BEGIN IMMEDIATE")).toThrow(/SQLITE_BUSY|database is locked/);
      });
    } finally {
      other.close();
    }
  });

  it("rejects an async callback instead of committing before it finishes", () => {
    expect(() => transaction(db, () => Promise.resolve())).toThrow(/synchronous/);
  });
});
