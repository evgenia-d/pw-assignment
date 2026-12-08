import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createProjectResponseSchema, projectListResponseSchema, settingsResponseSchema } from "@/contract/project";
import { errorBodySchema } from "@/contract/run";
import type { Db } from "@/server/db/client";
import { runs } from "@/server/db/schema";
import { type TestDb, seededTestDb } from "@/server/testing/helpers";
import { GET as getSettings } from "./[id]/route";
import { GET, POST } from "./route";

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

const post = (body: unknown) => POST(new Request("http://localhost/api/projects", { method: "POST", body: JSON.stringify(body) }));
const settings = (id: string) => getSettings(new Request(`http://localhost/api/projects/${id}`), { params: Promise.resolve({ id }) });

describe("POST /api/projects", () => {
  it("creates a project with a normalized website, competitors and the home page to check", async () => {
    const res = await post({ name: "Acme", websiteUrl: "www.acme.io/about", competitors: [{ name: "Rival", domain: "https://rival.com/x" }, { name: "Other" }] });
    expect(res.status).toBe(201);
    const { id } = createProjectResponseSchema.parse(await res.json());
    const s = settingsResponseSchema.parse(await (await settings(id)).json());
    expect(s).toMatchObject({ name: "Acme", websiteUrl: "https://www.acme.io", domain: "acme.io", evidenceUrls: ["https://www.acme.io/"] });
    expect(s.competitors.map((c) => [c.name, c.domain])).toEqual([
      ["Rival", "rival.com"],
      ["Other", null],
    ]);
  });

  it("returns 400 for a website that isn't one", async () => {
    const res = await post({ name: "Acme", websiteUrl: "localhost" });
    expect(res.status).toBe(400);
    expect(errorBodySchema.parse(await res.json()).error.message).toContain("websiteUrl");
  });

  it("returns 400 for a competitor named like the brand", async () => {
    expect((await post({ name: "Acme", websiteUrl: "acme.io", competitors: [{ name: "acme" }] })).status).toBe(400);
  });

  it("returns 400 for a missing name", async () => {
    expect((await post({ name: "  ", websiteUrl: "acme.io" })).status).toBe(400);
  });

  it("returns 400 for a body that isn't JSON", async () => {
    expect((await POST(new Request("http://localhost/api/projects", { method: "POST", body: "{nope" }))).status).toBe(400);
  });
});

describe("GET /api/projects", () => {
  it("lists projects with no last run before the first one", async () => {
    const body = projectListResponseSchema.parse(await (await GET()).json());
    expect(body.projects).toEqual([{ id: t.projectId, name: "Linear", websiteUrl: "https://linear.app", domain: "linear.app", lastRunAt: null }]);
  });

  it("gives each project the finish time of its newest succeeded run", async () => {
    const run = (createdAt: string, finishedAt: string, status: "succeeded" | "failed") =>
      t.db.insert(runs).values({ projectId: t.projectId, trigger: "run", status, modelConfig: "{}", createdAt, finishedAt }).run();
    run("2026-12-06T10:00:00.000Z", "2026-12-06T10:05:00.000Z", "succeeded");
    run("2026-12-07T10:00:00.000Z", "2026-12-07T10:05:00.000Z", "succeeded");
    run("2026-12-08T10:00:00.000Z", "2026-12-08T10:05:00.000Z", "failed");
    const body = projectListResponseSchema.parse(await (await GET()).json());
    expect(body.projects[0]?.lastRunAt).toBe("2026-12-07T10:05:00.000Z");
  });
});
