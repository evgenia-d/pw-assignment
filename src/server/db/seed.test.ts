import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Db, migrateDatabase, openDatabase } from "./client";
import { entities, entityAliases, evidenceUrls, projects, prompts } from "./schema";
import { parseSeedConfig, seedIfEmpty } from "./seed";

const NOW = "2026-12-05T12:00:00.000Z";
const config = parseSeedConfig(JSON.parse(readFileSync("seed/linear-config.json", "utf8")));

let dir: string;
let db: Db;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "promptwatch-seed-"));
  db = openDatabase(join(dir, "test.db"));
  migrateDatabase(db);
});

afterEach(() => {
  db.$client.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("seedIfEmpty", () => {
  it("seeds Linear with 4 competitors, 8 prompts and 15 evidence pages on an empty database", () => {
    expect(seedIfEmpty(db, config, NOW)).toBe(true);

    expect(db.select().from(projects).all().map((p) => p.name)).toEqual(["Linear"]);
    expect(db.select().from(entities).where(eq(entities.kind, "competitor")).all()).toHaveLength(4);
    expect(db.select().from(prompts).all()).toHaveLength(8);
    expect(db.select().from(evidenceUrls).all()).toHaveLength(15);
  });

  it("derives the brand's aliases from its name and domain", () => {
    seedIfEmpty(db, config, NOW);

    const aliases = db
      .select({ text: entityAliases.text, kind: entityAliases.kind })
      .from(entityAliases)
      .innerJoin(entities, eq(entities.id, entityAliases.entityId))
      .where(eq(entities.kind, "brand"))
      .all();
    expect(aliases).toEqual([
      { text: "Linear", kind: "name" },
      { text: "linear.app", kind: "domain" },
    ]);
  });

  it("does nothing when a project already exists", () => {
    seedIfEmpty(db, config, NOW);

    expect(seedIfEmpty(db, config, NOW)).toBe(false);
    expect(db.select().from(projects).all()).toHaveLength(1);
    expect(db.select().from(prompts).all()).toHaveLength(8);
  });
});

describe("parseSeedConfig", () => {
  it("rejects a prompt shorter than 10 characters", () => {
    expect(() => parseSeedConfig({ ...config, prompts: ["Too short"] })).toThrow();
  });
});
