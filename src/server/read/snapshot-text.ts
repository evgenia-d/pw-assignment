import "server-only";
import { inArray } from "drizzle-orm";
import type { Db } from "@/server/db/client";
import { snapshots } from "@/server/db/schema";

/**
 * The stored text of each readable page (fetched `ok`), once per snapshot. The judge stores quotes against
 * this text and the tabs re-check them against it, so both read it here: a page missing from the map has no
 * text to quote. Loaded apart from the group-source rows because every group shares the own pages, and a join
 * would copy each page's text once per group.
 */
export function readablePageTexts(db: Db, snapshotIds: Iterable<string>): Map<string, string> {
  const ids = [...new Set(snapshotIds)];
  if (ids.length === 0) return new Map();
  const rows = db.select({ id: snapshots.id, status: snapshots.status, text: snapshots.text }).from(snapshots).where(inArray(snapshots.id, ids)).all();
  return new Map(rows.flatMap((s) => (s.status === "ok" && s.text !== null ? [[s.id, s.text] as const] : [])));
}
