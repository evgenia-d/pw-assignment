import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type SettingsResponse, updateSettingsRequestSchema } from "@/contract/project";
import { entities, mentions } from "@/server/db/schema";
import { startRun } from "@/server/runs/runner";
import { waitForRun } from "@/server/runs/registry";
import { NOW, type TestDb, answer, fakeProvider, seededTestDb, testContext } from "@/server/testing/helpers";
import { getSettings, updateSettings } from "./settings";

let t: TestDb;
beforeEach(async () => {
  t = seededTestDb();
  const started = startRun(testContext(t.db, [fakeProvider("anthropic", () => answer("Linear or Jira or Notion."))]), t.projectId);
  if (!started.ok) throw new Error(started.code);
  await waitForRun(started.runId);
});
afterEach(() => {
  t.close();
});

function save(change: (s: SettingsResponse) => SettingsResponse) {
  const s = getSettings(t.db, t.projectId);
  if (!s) throw new Error("no project");
  const { name, websiteUrl, otherNames, competitors, evidenceUrls } = change(s);
  const result = updateSettings(t.db, t.projectId, updateSettingsRequestSchema.parse({ name, websiteUrl, otherNames, competitors, evidenceUrls }), NOW);
  if (!result.ok) throw new Error(result.code);
}

const idOf = (name: string) => t.db.select({ id: entities.id }).from(entities).where(eq(entities.name, name)).get()?.id ?? "";
const mentionRows = (entityId: string) => t.db.select().from(mentions).where(eq(mentions.entityId, entityId)).all().length;

describe("updateSettings and stored mention counts", () => {
  it("keeps a competitor's counts when its name and aliases are unchanged", () => {
    const jira = idOf("Jira");
    save((s) => s);
    expect(mentionRows(jira)).toBe(8);
  });

  it("clears a competitor's counts when it is renamed, so old counts never show under the new name", () => {
    const jira = idOf("Jira");
    save((s) => ({ ...s, competitors: s.competitors.map((c) => (c.id === jira ? { ...c, name: "Asana" } : c)) }));
    expect(mentionRows(jira)).toBe(0);
    expect(mentionRows(idOf("Notion"))).toBe(8);
  });

  it("clears the brand's counts when its other names change", () => {
    const linear = idOf("Linear");
    save((s) => ({ ...s, otherNames: ["Linear App"] }));
    expect(mentionRows(linear)).toBe(0);
  });

  it("deletes a removed competitor's mention rows with it", () => {
    const notion = idOf("Notion");
    save((s) => ({ ...s, competitors: s.competitors.filter((c) => c.id !== notion) }));
    expect(mentionRows(notion)).toBe(0);
    expect(t.db.select().from(entities).where(eq(entities.id, notion)).get()).toBeUndefined();
  });
});
