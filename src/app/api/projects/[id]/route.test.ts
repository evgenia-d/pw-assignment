import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type UpdateSettingsRequest, type SettingsResponse, settingsResponseSchema } from "@/contract/project";
import { errorBodySchema } from "@/contract/run";
import type { Db } from "@/server/db/client";
import { entityAliases, projects } from "@/server/db/schema";
import { NOW, type TestDb, seededTestDb } from "@/server/testing/helpers";
import { GET, PUT } from "./route";

const g = globalThis as typeof globalThis & { __promptwatchDb?: Db };
let t: TestDb;
beforeEach(() => {
  t = seededTestDb();
  g.__promptwatchDb = t.db;
});
afterEach(() => {
  delete g.__promptwatchDb;
  t.close();
});

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const get = async (id = t.projectId) => settingsResponseSchema.parse(await (await GET(new Request("http://localhost/x"), params(id))).json());
const put = (body: unknown, id = t.projectId) => PUT(new Request("http://localhost/x", { method: "PUT", body: JSON.stringify(body) }), params(id));

/** The current settings as a PUT body. */
function asRequest(s: SettingsResponse): UpdateSettingsRequest {
  return { name: s.name, websiteUrl: s.websiteUrl, otherNames: s.otherNames, competitors: s.competitors, evidenceUrls: s.evidenceUrls };
}
const configChangedAt = () => t.db.select({ at: projects.configChangedAt }).from(projects).get()?.at;

describe("GET /api/projects/:id", () => {
  it("returns the seeded settings", async () => {
    const s = await get();
    expect(s.name).toBe("Linear");
    expect(s.competitors.map((c) => c.name)).toEqual(["Jira", "GitHub Projects", "Notion", "Monday"]);
    expect(s.evidenceUrls).toHaveLength(15);
  });

  it("returns 404 for an unknown project", async () => {
    const res = await GET(new Request("http://localhost/x"), params("nope"));
    expect(res.status).toBe(404);
    expect(errorBodySchema.parse(await res.json()).error.code).toBe("not_found");
  });
});

describe("PUT /api/projects/:id", () => {
  it("adds, renames and removes competitors, keeping the ids of kept ones", async () => {
    const s = await get();
    const [jira, , notion] = s.competitors;
    if (!jira || !notion) throw new Error("seed changed");
    const res = await put({ ...asRequest(s), competitors: [{ ...notion, name: "Notion Projects" }, jira, { name: "Asana", domain: "asana.com" }] });
    expect(res.status).toBe(200);
    const after = await get();
    expect(after.competitors.map((c) => [c.name, c.domain])).toEqual([
      ["Notion Projects", "notion.com"],
      ["Jira", null],
      ["Asana", "asana.com"],
    ]);
    expect(after.competitors[0]?.id).toBe(notion.id);
    expect(after.competitors[1]?.id).toBe(jira.id);
  });

  it("swaps two competitor names without tripping the unique-name index", async () => {
    const s = await get();
    const [jira, github] = s.competitors;
    if (!jira || !github) throw new Error("seed changed");
    const res = await put({ ...asRequest(s), competitors: [{ ...jira, name: "GitHub Projects" }, { ...github, name: "Jira" }] });
    expect(res.status).toBe(200);
  });

  it("re-derives aliases from the new name and domain and stores other names", async () => {
    const s = await get();
    await put({ ...asRequest(s), name: "Linear", otherNames: ["Linear App"] });
    const aliases = t.db.select({ text: entityAliases.text, kind: entityAliases.kind }).from(entityAliases).all();
    expect(aliases).toContainEqual({ text: "Linear App", kind: "custom" });
    expect((await get()).otherNames).toEqual(["Linear App"]);
  });

  it("normalizes and dedupes pages to check", async () => {
    const s = await get();
    await put({ ...asRequest(s), evidenceUrls: ["https://linear.app/pricing/", "https://linear.app/pricing?utm_source=x", "https://linear.app/docs"] });
    expect((await get()).evidenceUrls).toEqual(["https://linear.app/pricing", "https://linear.app/docs"]);
  });

  it("returns 400 for a page to check on another site", async () => {
    const s = await get();
    const res = await put({ ...asRequest(s), evidenceUrls: ["https://evil.example/pricing"] });
    expect(res.status).toBe(400);
    expect(errorBodySchema.parse(await res.json()).error.message).toContain("evidenceUrls.0");
  });

  it("returns 400 for a page to check on a non-standard port (the fetcher would refuse it)", async () => {
    const s = await get();
    const res = await put({ ...asRequest(s), evidenceUrls: ["https://linear.app:8443/pricing"] });
    expect(res.status).toBe(400);
    expect(errorBodySchema.parse(await res.json()).error.message).toBe("evidenceUrls.0: Leave the port out: pages are only fetched on the standard ports.");
  });

  it("returns 400 for a competitor id from another project", async () => {
    const s = await get();
    const res = await put({ ...asRequest(s), competitors: [{ id: "not-ours", name: "Jira" }] });
    expect(res.status).toBe(400);
    expect(errorBodySchema.parse(await res.json()).error.code).toBe("unknown_competitor");
  });

  it("returns 400 for two competitors with the same name", async () => {
    const s = await get();
    expect((await put({ ...asRequest(s), competitors: [{ name: "Jira" }, { name: "jira" }] })).status).toBe(400);
  });

  it("returns 404 for an unknown project", async () => {
    const s = await get();
    expect((await put(asRequest(s), "nope")).status).toBe(404);
  });

  it("moves configChangedAt when something changed", async () => {
    const s = await get();
    await put({ ...asRequest(s), otherNames: ["Linear App"] });
    expect(configChangedAt()).not.toBe(NOW);
  });

  it("leaves configChangedAt alone when the form is saved unchanged", async () => {
    const s = await get();
    await put(asRequest(s));
    expect(configChangedAt()).toBe(NOW);
  });

  it("changes nothing when the body is invalid", async () => {
    const before = await get();
    await put({ ...asRequest(before), competitors: [{ name: "" }] });
    expect(await get()).toEqual(before);
    expect(t.db.select().from(projects).where(eq(projects.id, t.projectId)).get()?.configChangedAt).toBe(NOW);
  });
});
