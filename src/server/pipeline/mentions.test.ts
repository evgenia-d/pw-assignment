import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { answers, entities, mentions } from "@/server/db/schema";
import { startRun } from "@/server/runs/runner";
import { waitForRun } from "@/server/runs/registry";
import { type TestDb, answer, fakeProvider, httpError, seededTestDb, testContext } from "@/server/testing/helpers";
import { mentionsStage } from "./mentions";

let t: TestDb;
beforeEach(() => {
  t = seededTestDb();
});
afterEach(() => {
  t.close();
});

async function runWith(reply: (prompt: string) => ReturnType<typeof answer> | Error) {
  const ctx = testContext(t.db, [fakeProvider("anthropic", (p) => reply(p))]);
  const started = startRun(ctx, t.projectId);
  if (!started.ok) throw new Error(started.code);
  await waitForRun(started.runId);
  return { ctx, runId: started.runId };
}

/** Mention counts of one answer, keyed by entity name. */
function countsFor(answerId: string): Record<string, number> {
  const rows = t.db
    .select({ name: entities.name, count: mentions.count })
    .from(mentions)
    .innerJoin(entities, eq(entities.id, mentions.entityId))
    .where(eq(mentions.answerId, answerId))
    .all();
  return Object.fromEntries(rows.map((r) => [r.name, r.count]));
}

describe("mentions stage", () => {
  it("stores a count per answer × entity, 0 when not mentioned", async () => {
    const { runId } = await runWith(() => answer("**Linear** beats Jira. Linear's cycles help; see linear.app. Integrates with GitHub."));
    const first = t.db.select().from(answers).where(eq(answers.runId, runId)).get();
    if (!first) throw new Error("no answer");
    expect(countsFor(first.id)).toEqual({ Linear: 3, Jira: 1, "GitHub Projects": 0, Notion: 0, Monday: 0 });
  });

  it("stores no mention rows for a failed answer", async () => {
    const { runId } = await runWith((p) => (p.includes("SOC 2") ? httpError(400) : answer("Linear.")));
    const failed = t.db.select().from(answers).where(eq(answers.runId, runId)).all().find((a) => a.status === "failed");
    if (!failed) throw new Error("no failed answer");
    expect(countsFor(failed.id)).toEqual({});
  });

  it("replaces the run's rows when run again", async () => {
    const { ctx, runId } = await runWith(() => answer("Linear and Notion."));
    const before = t.db.select().from(mentions).all().length;
    await mentionsStage.run(ctx, runId);
    expect(t.db.select().from(mentions).all()).toHaveLength(before);
    expect(before).toBe(8 * 5);
  });
});
