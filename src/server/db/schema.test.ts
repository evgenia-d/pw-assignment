import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Db, migrateDatabase, openDatabase } from "./client";
import {
  answers,
  citations,
  claimGroups,
  claims,
  entities,
  groupSources,
  mentions,
  projects,
  prompts,
  quotes,
  runs,
  snapshots,
  usage,
} from "./schema";

const NOW = "2026-12-05T12:00:00.000Z";

let dir: string;
let db: Db;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "promptwatch-schema-"));
  db = openDatabase(join(dir, "test.db"));
  migrateDatabase(db);
});

afterEach(() => {
  db.$client.close();
  rmSync(dir, { recursive: true, force: true });
});

function insertProject(): string {
  return db
    .insert(projects)
    .values({ name: "Linear", websiteUrl: "https://linear.app", domain: "linear.app", createdAt: NOW, configChangedAt: NOW })
    .returning({ id: projects.id })
    .get().id;
}

function insertRun(projectId: string, status: "queued" | "running" | "succeeded"): string {
  return db
    .insert(runs)
    .values({ projectId, trigger: "run", status, modelConfig: "{}", createdAt: NOW })
    .returning({ id: runs.id })
    .get().id;
}

function insertPrompt(projectId: string, text = "How much does Linear cost?"): string {
  return db
    .insert(prompts)
    .values({ projectId, text, position: 0, createdAt: NOW, updatedAt: NOW })
    .returning({ id: prompts.id })
    .get().id;
}

function insertAnswer(runId: string, promptId: string, extra: { copiedFromAnswerId?: string } = {}): string {
  return db
    .insert(answers)
    .values({
      runId,
      promptId,
      promptText: "How much does Linear cost?",
      provider: "anthropic",
      modelId: "claude-haiku-5-5",
      status: "succeeded",
      createdAt: NOW,
      ...extra,
    })
    .returning({ id: answers.id })
    .get().id;
}

function insertUsage(runId: string, costMicros: number | null, answerId: string | null = null): void {
  db.insert(usage)
    .values({ runId, answerId, step: "answer", provider: "perplexity", modelId: "perplexity/sonar", costMicros, ok: true, latencyMs: 900, createdAt: NOW })
    .run();
}

describe("runs", () => {
  it("rejects a second active run for the same project", () => {
    const projectId = insertProject();
    insertRun(projectId, "running");

    expect(() => insertRun(projectId, "queued")).toThrow(/UNIQUE constraint failed/);
  });

  it("allows a new run once the previous one has finished", () => {
    const projectId = insertProject();
    insertRun(projectId, "succeeded");

    expect(() => insertRun(projectId, "running")).not.toThrow();
  });
});

describe("answers", () => {
  it("rejects a second answer for the same prompt and provider in one run", () => {
    const projectId = insertProject();
    const runId = insertRun(projectId, "running");
    const promptId = insertPrompt(projectId);
    insertAnswer(runId, promptId);

    expect(() => insertAnswer(runId, promptId)).toThrow(/UNIQUE constraint failed/);
  });
});

describe("usage", () => {
  it("stores an unknown cost as null, not $0", () => {
    const runId = insertRun(insertProject(), "running");

    insertUsage(runId, null);

    expect(db.select({ cost: usage.costMicros }).from(usage).get()).toEqual({ cost: null });
  });
});

describe("quotes", () => {
  it("accepts a quote that is 20 UTF-16 units long but has an emoji", () => {
    // JS counts 20 here; SQLite's length() counts 19 code points. The 20–400 rule is the domain's.
    const quote = "🚀 Unlimited issues!";
    expect(quote.length).toBe(20);
    const runId = insertRun(insertProject(), "running");
    const groupId = db
      .insert(claimGroups)
      .values({ runId, canonicalText: "Linear Free has unlimited issues", category: "plans_limits", position: 0 })
      .returning({ id: claimGroups.id })
      .get().id;
    const snapshotId = db
      .insert(snapshots)
      .values({ runId, url: "https://linear.app/pricing", normalizedUrl: "https://linear.app/pricing", sourceType: "own", status: "ok", text: quote, fetchedAt: NOW })
      .returning({ id: snapshots.id })
      .get().id;
    const groupSourceId = db
      .insert(groupSources)
      .values({ groupId, snapshotId, tier: "own", position: 0 })
      .returning({ id: groupSources.id })
      .get().id;

    expect(() =>
      db.insert(quotes).values({ groupSourceId, text: quote, label: "related", start: 0, end: quote.length, position: 0 }).run(),
    ).not.toThrow();
  });
});

describe("prompts", () => {
  it("deleting a prompt deletes its answers", () => {
    const projectId = insertProject();
    const runId = insertRun(projectId, "succeeded");
    const promptId = insertPrompt(projectId);
    insertAnswer(runId, promptId);

    db.delete(prompts).where(eq(prompts.id, promptId)).run();

    expect(db.select().from(answers).all()).toHaveLength(0);
  });

  it("deleting a prompt removes its answers' citations, mentions and claims and keeps their usage rows", () => {
    const projectId = insertProject();
    const runId = insertRun(projectId, "succeeded");
    const deletedPrompt = insertPrompt(projectId);
    const keptPrompt = insertPrompt(projectId, "Is Linear SOC 2 compliant?");
    const answerId = insertAnswer(runId, deletedPrompt);
    // A Re-check copy of the answer, under a prompt that stays.
    const copyRunId = insertRun(projectId, "running");
    const copyId = insertAnswer(copyRunId, keptPrompt, { copiedFromAnswerId: answerId });
    const entityId = db
      .insert(entities)
      .values({ projectId, kind: "brand", name: "Linear", domain: "linear.app", position: 0, createdAt: NOW })
      .returning({ id: entities.id })
      .get().id;
    db.insert(citations).values({ answerId, url: "https://linear.app/pricing", normalizedUrl: "https://linear.app/pricing", sourceType: "own", position: 0 }).run();
    db.insert(mentions).values({ answerId, entityId, count: 2 }).run();
    db.insert(claims)
      .values({ answerId, text: "Linear Basic costs $8", category: "pricing", subject: "Linear Basic", attribute: "price", value: "$8", polarity: "affirms", spanStart: 0, spanEnd: 10, position: 0 })
      .run();
    insertUsage(runId, 1_000, answerId);

    db.delete(prompts).where(eq(prompts.id, deletedPrompt)).run();

    expect(db.select().from(citations).all()).toHaveLength(0);
    expect(db.select().from(mentions).all()).toHaveLength(0);
    expect(db.select().from(claims).all()).toHaveLength(0);
    // Money spent stays in the usage log; it just no longer points at an answer.
    expect(db.select({ answerId: usage.answerId }).from(usage).all()).toEqual([{ answerId: null }]);
    expect(db.select({ copiedFrom: answers.copiedFromAnswerId }).from(answers).where(eq(answers.id, copyId)).get()).toEqual({ copiedFrom: null });
  });
});
