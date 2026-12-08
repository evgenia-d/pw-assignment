import "server-only";
import { and, asc, eq, notInArray } from "drizzle-orm";
import type { SettingsResponse, UpdateSettingsInput } from "@/contract/project";
import { type Db, type Tx, transaction } from "@/server/db/client";
import { entities, evidenceUrls, projects } from "@/server/db/schema";
import { refuseWhileRunning } from "@/server/runs/latest";
import { insertEntity, loadEntities, markConfigChanged, replaceAliases } from "./entities";

export type UpdateSettingsResult =
  | { ok: true; settings: SettingsResponse }
  | { ok: false; status: 400 | 404 | 409; code: "not_found" | "unknown_competitor" | "run_active"; message: string };

const customNames = (aliases: readonly { text: string; kind: string }[]) => aliases.filter((a) => a.kind === "custom").map((a) => a.text);

function readSettings(db: Db | Tx, projectId: string): SettingsResponse | null {
  const project = db.select().from(projects).where(eq(projects.id, projectId)).get();
  if (!project) return null;
  const entityList = loadEntities(db, projectId);
  const brand = entityList.find((e) => e.kind === "brand");
  const urls = db.select({ url: evidenceUrls.url }).from(evidenceUrls).where(eq(evidenceUrls.projectId, projectId)).orderBy(asc(evidenceUrls.position)).all();
  return {
    id: project.id,
    name: project.name,
    websiteUrl: project.websiteUrl,
    domain: project.domain,
    otherNames: brand ? customNames(brand.aliases) : [],
    competitors: entityList
      .filter((e) => e.kind === "competitor")
      .map((e) => ({ id: e.id, name: e.name, domain: e.domain, otherNames: customNames(e.aliases) })),
    evidenceUrls: urls.map((u) => u.url),
  };
}

export function getSettings(db: Db, projectId: string): SettingsResponse | null {
  return readSettings(db, projectId);
}

/** What the stale banner compares: everything the user can change, ids left out. */
function fingerprint(s: SettingsResponse): string {
  return JSON.stringify([s.name, s.websiteUrl, s.otherNames, s.competitors.map((c) => [c.name, c.domain, c.otherNames]), s.evidenceUrls]);
}

/**
 * Replaces the project's settings in one transaction. Competitors keep their ids (past runs' mention
 * rows stay linked) unless their aliases changed (then their counts are cleared); a removed competitor is
 * deleted with its mention rows. `configChangedAt` moves only
 * when something actually changed, so saving an untouched form doesn't raise the stale banner.
 */
export function updateSettings(db: Db, projectId: string, input: UpdateSettingsInput, now: string): UpdateSettingsResult {
  return transaction(db, (tx): UpdateSettingsResult => {
    const before = readSettings(tx, projectId);
    if (!before) return { ok: false, status: 404, code: "not_found", message: "Project not found." };
    // A changed name clears that entity's mention counts in every run, the active one included: its
    // extraction would then find no answers that mention the brand.
    const running = refuseWhileRunning(tx, projectId, "Save the settings");
    if (running) return running;
    const known = new Set(before.competitors.map((c) => c.id));
    if (input.competitors.some((c) => c.id !== undefined && !known.has(c.id))) {
      return { ok: false, status: 400, code: "unknown_competitor", message: "A competitor in the form no longer exists. Reload and try again." };
    }

    const { websiteUrl, domain } = input.websiteUrl;
    tx.update(projects).set({ name: input.name, websiteUrl, domain }).where(eq(projects.id, projectId)).run();

    const keptIds = input.competitors.flatMap((c) => (c.id ? [c.id] : []));
    tx.delete(entities)
      .where(and(eq(entities.projectId, projectId), eq(entities.kind, "competitor"), keptIds.length > 0 ? notInArray(entities.id, keptIds) : undefined))
      .run();

    // Names are unique per project: park kept entities on a temporary name first, so swapping two
    // names (or renaming a competitor to the brand's old name) can't trip the unique index mid-way.
    tx.update(entities).set({ name: entities.id }).where(eq(entities.projectId, projectId)).run();

    const brand = tx.select({ id: entities.id }).from(entities).where(and(eq(entities.projectId, projectId), eq(entities.kind, "brand"))).get();
    if (!brand) throw new Error(`project ${projectId} has no brand entity`);
    tx.update(entities).set({ name: input.name, domain, position: 0 }).where(eq(entities.id, brand.id)).run();
    replaceAliases(tx, brand.id, { name: input.name, domain, otherNames: input.otherNames });

    input.competitors.forEach((c, i) => {
      const entity = { name: c.name, domain: c.domain, otherNames: c.otherNames };
      if (c.id) {
        tx.update(entities).set({ name: c.name, domain: c.domain, position: i + 1 }).where(eq(entities.id, c.id)).run();
        replaceAliases(tx, c.id, entity);
      } else {
        insertEntity(tx, projectId, { kind: "competitor", ...entity, position: i + 1 }, now);
      }
    });

    tx.delete(evidenceUrls).where(eq(evidenceUrls.projectId, projectId)).run();
    input.evidenceUrls.forEach((url, position) => {
      tx.insert(evidenceUrls).values({ projectId, url, position, createdAt: now }).run();
    });

    const after = readSettings(tx, projectId);
    if (!after) throw new Error("project vanished inside its own transaction");
    if (fingerprint(after) !== fingerprint(before)) {
      markConfigChanged(tx, projectId, now);
    }
    return { ok: true, settings: after };
  });
}
