import "server-only";
import { type Column, eq, getTableColumns, inArray } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { z } from "zod";
import { findKeyLike } from "@/domain/secrets";
import { getProjectHeader } from "@/server/projects/projects";
import { type Db, type Tx, transaction } from "./client";
import {
  answers,
  citations,
  claimGroups,
  claims,
  entities,
  entityAliases,
  evidenceUrls,
  groupSources,
  mentions,
  projects,
  prompts,
  quotes,
  runs,
  snapshots,
  usage,
} from "./schema";

/**
 * The recorded run (SPEC +A3): one finished run with its project, every row with its original id, so a
 * fresh install shows a real check without keys. Written by `scripts/export-seed-run.ts`, never by hand;
 * imported by `npm run db:setup` into an empty database only.
 */

/**
 * A row schema built from the table's own column definitions (type, enum values, null), so the file
 * format can't drift from the schema. Primary keys are required (an id made on import would break the
 * rows that point at it). Another column may be missing when it is nullable or has a database default,
 * so a seed exported before a migration added a column still imports. Unknown keys are refused.
 */
function rowSchema<T extends SQLiteTable>(table: T): z.ZodType<T["$inferInsert"]> {
  const shape: Record<string, z.ZodType> = {};
  for (const [key, col] of Object.entries(getTableColumns(table)) as [string, Column][]) {
    const values = col.enumValues;
    const base: z.ZodType =
      col.dataType === "boolean" ? z.boolean() : col.dataType === "number" ? z.number().int() : values && values.length > 0 ? z.enum(values as [string, ...string[]]) : z.string();
    const nullable = col.notNull ? base : base.nullable();
    shape[key] = col.primary ? base : col.hasDefault || !col.notNull ? nullable.optional() : nullable;
  }
  // The shape is derived from T's columns, so the parsed row is T's insert type (the return annotation
  // states what zod can't infer from a shape built at runtime).
  return z.strictObject(shape);
}

const rows = <T extends SQLiteTable>(table: T) => z.array(rowSchema(table));

/** Every table of one run, in insert order (each after the tables it references). */
const tablesSchema = z.strictObject({
  projects: rows(projects),
  entities: rows(entities),
  entityAliases: rows(entityAliases),
  evidenceUrls: rows(evidenceUrls),
  prompts: rows(prompts),
  runs: rows(runs),
  answers: rows(answers),
  citations: rows(citations),
  mentions: rows(mentions),
  claimGroups: rows(claimGroups),
  claims: rows(claims),
  snapshots: rows(snapshots),
  groupSources: rows(groupSources),
  quotes: rows(quotes),
  usage: rows(usage),
});

export const seedRunSchema = z.strictObject({
  format: z.literal(1),
  /** When the run was recorded: the header tag "Recorded run · date". */
  recordedAt: z.iso.datetime(),
  script: z.literal("scripts/export-seed-run.ts"),
  tables: tablesSchema,
});
export type SeedRun = z.infer<typeof seedRunSchema>;

export type ExportResult = { ok: true; seed: SeedRun } | { ok: false; reason: string };

/**
 * One succeeded run and its project as a seed. Refused when the run isn't succeeded, when the project's
 * settings changed after the run (the demo would open on the stale banner), or when any value looks like
 * an API key.
 */
export function exportSeedRun(db: Db, runId: string, secrets: readonly string[]): ExportResult {
  const run = db.select().from(runs).where(eq(runs.id, runId)).get();
  if (!run) return { ok: false, reason: `no run ${runId}` };
  if (run.status !== "succeeded") return { ok: false, reason: `run is ${run.status}, not succeeded` };
  const header = getProjectHeader(db, run.projectId);
  if (header?.shownRun?.id !== run.id) return { ok: false, reason: "not the project's latest succeeded run" };
  if (header.stale) return { ok: false, reason: "project settings changed after this run; it would open stale" };

  const projectId = run.projectId;
  const entityRows = db.select().from(entities).where(eq(entities.projectId, projectId)).all();
  const answerRows = db.select().from(answers).where(eq(answers.runId, runId)).all();
  const answerIds = answerRows.map((a) => a.id);
  const groupRows = db.select().from(claimGroups).where(eq(claimGroups.runId, runId)).all();
  const sourceRows = groupRows.length === 0 ? [] : db.select().from(groupSources).where(inArray(groupSources.groupId, groupRows.map((g) => g.id))).all();

  const tables = {
    projects: db.select().from(projects).where(eq(projects.id, projectId)).all(),
    entities: entityRows,
    entityAliases: entityRows.length === 0 ? [] : db.select().from(entityAliases).where(inArray(entityAliases.entityId, entityRows.map((e) => e.id))).all(),
    evidenceUrls: db.select().from(evidenceUrls).where(eq(evidenceUrls.projectId, projectId)).all(),
    prompts: db.select().from(prompts).where(eq(prompts.projectId, projectId)).all(),
    // The recorded run is the only run in the seed; its tag comes from recordedAt.
    runs: [{ ...run, recordedAt: run.createdAt }],
    // A Re-check copy points at an answer of another run, which isn't exported.
    answers: answerRows.map((a) => ({ ...a, copiedFromAnswerId: null })),
    citations: answerIds.length === 0 ? [] : db.select().from(citations).where(inArray(citations.answerId, answerIds)).all(),
    mentions: answerIds.length === 0 ? [] : db.select().from(mentions).where(inArray(mentions.answerId, answerIds)).all(),
    claimGroups: groupRows,
    claims: answerIds.length === 0 ? [] : db.select().from(claims).where(inArray(claims.answerId, answerIds)).all(),
    snapshots: db.select().from(snapshots).where(eq(snapshots.runId, runId)).all(),
    groupSources: sourceRows,
    quotes: sourceRows.length === 0 ? [] : db.select().from(quotes).where(inArray(quotes.groupSourceId, sourceRows.map((s) => s.id))).all(),
    usage: db.select().from(usage).where(eq(usage.runId, runId)).all(),
  } satisfies SeedRun["tables"];

  const seed: SeedRun = { format: 1, recordedAt: run.createdAt, script: "scripts/export-seed-run.ts", tables };
  const json = JSON.stringify(seed);
  const keyLike = findKeyLike(json, secrets);
  if (keyLike) return { ok: false, reason: `a value looks like an API key (${keyLike}); not writing` };
  // Read back as a fresh install will, so a file the import would reject is never written.
  const readBack = seedRunSchema.safeParse(JSON.parse(json));
  if (!readBack.success) {
    const paths = [...new Set(readBack.error.issues.map((i) => i.path.join(".")))].slice(0, 3);
    return { ok: false, reason: `the import would reject it (${paths.join(", ")}); not writing` };
  }
  return { ok: true, seed };
}

/**
 * Imports the recorded run when the database has no project yet, in one BEGIN IMMEDIATE transaction (the
 * emptiness check included, so two starting processes can't both import). The seed is loaded only then,
 * so a seed file that no longer parses can't stop an app whose database was filled long ago. The
 * database's foreign keys and CHECK constraints validate the rows as they go in; any failure rolls back
 * the whole import. Returns whether it imported.
 */
export function importSeedRunIfEmpty(db: Db, load: () => SeedRun): boolean {
  return transaction(db, (tx) => {
    if (tx.select({ id: projects.id }).from(projects).limit(1).get()) return false;
    const t = load().tables;
    // In the order of tablesSchema (each table after the ones it references), one call per table so each
    // insert is type-checked against its own table. A table added to the schema must be added here too:
    // the round-trip test in seed-run.test.ts compares every tab before and after the import.
    insertAll(tx, projects, t.projects);
    insertAll(tx, entities, t.entities);
    insertAll(tx, entityAliases, t.entityAliases);
    insertAll(tx, evidenceUrls, t.evidenceUrls);
    insertAll(tx, prompts, t.prompts);
    insertAll(tx, runs, t.runs);
    insertAll(tx, answers, t.answers);
    insertAll(tx, citations, t.citations);
    insertAll(tx, mentions, t.mentions);
    insertAll(tx, claimGroups, t.claimGroups);
    insertAll(tx, claims, t.claims);
    insertAll(tx, snapshots, t.snapshots);
    insertAll(tx, groupSources, t.groupSources);
    insertAll(tx, quotes, t.quotes);
    insertAll(tx, usage, t.usage);
    return true;
  });
}

function insertAll<T extends SQLiteTable>(tx: Tx, table: T, rows: readonly T["$inferInsert"][]): void {
  for (const row of rows) tx.insert(table).values(row).run();
}

export function parseSeedRun(input: unknown): SeedRun {
  return seedRunSchema.parse(input);
}
