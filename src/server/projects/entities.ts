import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { type Alias, type EntityKind, buildAliases } from "@/domain/aliases";
import type { Db, Tx } from "@/server/db/client";
import { entities, entityAliases, mentions, projects, runs } from "@/server/db/schema";

export interface EntityWithAliases {
  id: string;
  kind: EntityKind;
  name: string;
  domain: string | null;
  aliases: Alias[];
}

/** The project's brand and competitors in configured order (brand first), each with its aliases. */
export function loadEntities(db: Db | Tx, projectId: string): EntityWithAliases[] {
  const rows = db
    .select({ id: entities.id, kind: entities.kind, name: entities.name, domain: entities.domain })
    .from(entities)
    .where(eq(entities.projectId, projectId))
    .orderBy(asc(entities.position))
    .all();
  if (rows.length === 0) return [];
  const aliases = db
    .select({ entityId: entityAliases.entityId, text: entityAliases.text, kind: entityAliases.kind })
    .from(entityAliases)
    .where(inArray(entityAliases.entityId, rows.map((r) => r.id)))
    // Insertion order: name, domain, then other names as the user listed them.
    .orderBy(sql`rowid`)
    .all();
  return rows.map((r) => ({ ...r, aliases: aliases.filter((a) => a.entityId === r.id).map(({ text, kind }) => ({ text, kind })) }));
}

interface EntityInput {
  name: string;
  domain: string | null;
  otherNames: readonly string[];
}

/** One entity row and its aliases (derived from name + domain, plus other names). Seed, create and settings share it. */
export function insertEntity(tx: Tx, projectId: string, entity: EntityInput & { kind: EntityKind; position: number }, now: string): string {
  const row = tx
    .insert(entities)
    .values({ projectId, kind: entity.kind, name: entity.name, domain: entity.domain, position: entity.position, createdAt: now })
    .returning({ id: entities.id })
    .get();
  for (const alias of buildAliases(entity)) tx.insert(entityAliases).values({ entityId: row.id, ...alias }).run();
  return row.id;
}

/**
 * Replaces an entity's aliases. When they changed, its stored mention counts were made with other
 * strings (a renamed competitor would show its old counts under the new name), so they are deleted and
 * the entity shows "—" until the next run, like one added after the run.
 */
export function replaceAliases(tx: Tx, entityId: string, entity: EntityInput): void {
  const key = (list: readonly Alias[]) => JSON.stringify(list.map((a) => [a.kind, a.text]));
  const before = tx.select({ text: entityAliases.text, kind: entityAliases.kind }).from(entityAliases).where(eq(entityAliases.entityId, entityId)).orderBy(sql`rowid`).all();
  const after = buildAliases(entity);
  if (key(before) === key(after)) return;
  tx.delete(entityAliases).where(eq(entityAliases.entityId, entityId)).run();
  for (const alias of after) tx.insert(entityAliases).values({ entityId, ...alias }).run();
  tx.delete(mentions).where(eq(mentions.entityId, entityId)).run();
}

/**
 * Raises the stale banner: call inside the transaction of every write to prompts, brand, aliases,
 * competitors or pages to check (SPEC Edge cases). Slice 8's prompt writes call it too.
 */
export function markConfigChanged(tx: Tx, projectId: string, now: string): void {
  tx.update(projects).set({ configChangedAt: now }).where(eq(projects.id, projectId)).run();
}

/** The brand of the run's project, with its aliases (check prompts and the "names the brand" rule). */
export function brandForRun(db: Db | Tx, runId: string): EntityWithAliases {
  const run = db.select({ projectId: runs.projectId }).from(runs).where(eq(runs.id, runId)).get();
  const brand = run ? loadEntities(db, run.projectId).find((e) => e.kind === "brand") : undefined;
  if (!brand) throw new Error(`run ${runId} or its brand not found`);
  return brand;
}

/** The brand's and competitors' domains, as citations are tagged own / competitor / third-party with them. */
export function sourceDomainsOf(db: Db | Tx, projectId: string): { brandDomain: string; competitorDomains: string[] } {
  const project = db.select({ domain: projects.domain }).from(projects).where(eq(projects.id, projectId)).get();
  const competitorDomains = db
    .select({ domain: entities.domain })
    .from(entities)
    .where(and(eq(entities.projectId, projectId), eq(entities.kind, "competitor")))
    .all()
    .flatMap((e) => (e.domain ? [e.domain] : []));
  return { brandDomain: project?.domain ?? "", competitorDomains };
}
