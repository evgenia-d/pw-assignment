import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Db, migrateDatabase, migrateFrom, openDatabase, transaction } from "./client";
import { answers, citations, projects, prompts, runs } from "./schema";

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

describe("migrateDatabase", () => {
  /** A copy of drizzle/ holding only the first `n` migrations: a database as an older checkout left it. */
  function olderMigrations(n: number): string {
    const folder = join(dir, "older");
    mkdirSync(join(folder, "meta"), { recursive: true });
    const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { idx: number; tag: string }[] };
    journal.entries = journal.entries.filter((e) => e.idx < n);
    writeFileSync(join(folder, "meta", "_journal.json"), JSON.stringify(journal));
    for (const e of journal.entries) copyFileSync(join("drizzle", `${e.tag}.sql`), join(folder, `${e.tag}.sql`));
    return folder;
  }

  it("keeps child rows when a migration rebuilds a parent table (drop + rename must not cascade)", () => {
    const older = openDatabase(join(dir, "older.db"));
    migrateFrom(older, olderMigrations(3));
    const projectId = older.insert(projects).values(project).returning({ id: projects.id }).get().id;
    const promptId = older.insert(prompts).values({ projectId, text: "Is Linear good?", position: 0, createdAt: NOW, updatedAt: NOW }).returning({ id: prompts.id }).get().id;
    const runId = older.insert(runs).values({ projectId, trigger: "run", status: "succeeded", modelConfig: "{}", createdAt: NOW }).returning({ id: runs.id }).get().id;
    const answerId = older
      .insert(answers)
      .values({ runId, promptId, promptText: "Is Linear good?", provider: "anthropic", modelId: "m", status: "succeeded", createdAt: NOW })
      .returning({ id: answers.id })
      .get().id;
    older.insert(citations).values({ answerId, url: "https://linear.app", normalizedUrl: "https://linear.app", sourceType: "own", position: 0 }).run();

    migrateDatabase(older);
    expect(older.select().from(answers).all()).toHaveLength(1);
    expect(older.select().from(citations).all()).toHaveLength(1);
    expect(older.$client.pragma("foreign_keys", { simple: true })).toBe(1);
    older.$client.close();
  });

  it("copies a database with data before applying pending migrations, and not when it is up to date", () => {
    const file = join(dir, "older.db");
    const older = openDatabase(file);
    migrateFrom(older, olderMigrations(3));
    older.insert(projects).values(project).run();
    migrateDatabase(older);
    const copy = new Database(`${file}.before-migration-3`, { readonly: true });
    expect(copy.prepare("select count(*) as n from __drizzle_migrations").get()).toEqual({ n: 3 });
    expect(copy.prepare("select count(*) as n from projects").get()).toEqual({ n: 1 });
    copy.close();
    migrateDatabase(older);
    expect(readdirSync(dir).filter((f) => f.includes("before-migration"))).toEqual(["older.db.before-migration-3"]);
    older.$client.close();
  });

  it("makes no copy of a new database", () => {
    expect(readdirSync(dir).filter((f) => f.includes("before-migration"))).toEqual([]);
  });
});
