import { and, desc, eq } from "drizzle-orm";
import { APICallError } from "ai";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { UNREADABLE_BODY } from "@/server/providers/shared";
import { answers, citations, prompts, runs, usage } from "@/server/db/schema";
import { type TestDb, answer, fakeProvider, httpError, seededTestDb, testContext } from "@/server/testing/helpers";
import { answersStage } from "@/server/pipeline/answers";
import { interruptUnfinishedRuns, startRun } from "./runner";
import { NEXT_STAGE } from "./context";
import { runJob, waitForRun } from "./registry";

let t: TestDb;
beforeEach(() => {
  t = seededTestDb();
});
afterEach(() => {
  t.close();
});

const ok = () => answer("**Linear** costs $10 per user.");

/** What a second server process's startup recovery does to a run it has no job for. */
function interruptUnfinishedRunsFromAnotherProcess(runId: string) {
  t.db.update(runs).set({ status: "interrupted", finishedAt: "2026-12-05T13:00:00.000Z" }).where(eq(runs.id, runId)).run();
  t.db.update(answers).set({ status: "interrupted" }).where(eq(answers.runId, runId)).run();
}

async function startAndWait(ctx: Parameters<typeof startRun>[0]) {
  const started = startRun(ctx, t.projectId);
  if (!started.ok) throw new Error(`start failed: ${started.code}`);
  await waitForRun(started.runId);
  const run = t.db.select().from(runs).where(eq(runs.id, started.runId)).get();
  const rows = t.db.select().from(answers).where(eq(answers.runId, started.runId)).all();
  return { runId: started.runId, run, rows };
}

describe("startRun", () => {
  it("asks every prompt on every configured provider and stores the answers", async () => {
    const ctx = testContext(t.db, [fakeProvider("anthropic", ok), fakeProvider("openai", ok)]);
    const { run, rows } = await startAndWait(ctx);
    expect(run?.status).toBe("succeeded");
    expect(rows).toHaveLength(16);
    expect(rows.every((r) => r.status === "succeeded")).toBe(true);
  });

  it("stores plainText with markdown stripped next to the text as returned", async () => {
    const { rows } = await startAndWait(testContext(t.db, [fakeProvider("anthropic", ok)]));
    expect(rows[0]).toMatchObject({ text: "**Linear** costs $10 per user.", plainText: "Linear costs $10 per user." });
  });

  it("snapshots the prompt text and model on each answer", async () => {
    const { rows } = await startAndWait(testContext(t.db, [fakeProvider("anthropic", ok)]));
    const prompt = t.db.select().from(prompts).where(eq(prompts.id, rows[0]?.promptId ?? "")).get();
    expect(rows[0]?.promptText).toBe(prompt?.text);
    expect(rows[0]?.modelId).toBe("claude-haiku-5-5");
  });

  it("stores a 429 then success as one answer with retries = 1 and a usage row per attempt", async () => {
    const flaky = fakeProvider("anthropic", (_p, n) => (n === 0 ? httpError(429) : ok()));
    const { runId, rows } = await startAndWait(testContext(t.db, [flaky]));
    expect(rows.every((r) => r.status === "succeeded" && r.retries === 1)).toBe(true);
    const rowsUsage = t.db.select().from(usage).where(and(eq(usage.runId, runId), eq(usage.step, "answer"))).all();
    expect(rowsUsage).toHaveLength(16);
    expect(rowsUsage.filter((u) => !u.ok).every((u) => u.errorType === "rate_limit" && u.costMicros === 0)).toBe(true);
  });

  it("does not retry a 400 and fails only that cell", async () => {
    const provider = fakeProvider("anthropic", (p) => (p.startsWith("Linear vs Jira") ? httpError(400) : ok()));
    const { rows } = await startAndWait(testContext(t.db, [provider]));
    const failed = rows.filter((r) => r.status === "failed");
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ errorType: "client", retries: 0 });
    expect(provider.calls.filter((p) => p.startsWith("Linear vs Jira"))).toHaveLength(1);
  });

  it("keeps the other providers' answers when one provider fails entirely", async () => {
    const down = fakeProvider("openai", () => httpError(503));
    const { run, rows } = await startAndWait(testContext(t.db, [fakeProvider("anthropic", ok), down]));
    expect(run?.status).toBe("succeeded");
    expect(rows.filter((r) => r.provider === "anthropic" && r.status === "succeeded")).toHaveLength(8);
    expect(rows.filter((r) => r.provider === "openai").every((r) => r.status === "failed" && r.retries === 2)).toBe(true);
  });

  it("stores a fixed message on a failed answer, never the provider's error text (it can echo a masked key)", async () => {
    const leaky = new APICallError({ message: "Incorrect API key provided: sk-proj-****abcd", url: "https://api.example/v1", requestBodyValues: {}, statusCode: 401, responseBody: "{}" });
    const { rows } = await startAndWait(testContext(t.db, [fakeProvider("anthropic", ok), fakeProvider("openai", () => leaky)]));
    const failed = rows.filter((r) => r.provider === "openai");
    expect(failed.every((r) => r.status === "failed" && r.errorType === "client" && r.errorMessage === "Request refused")).toBe(true);
  });

  it("labels a succeeded answer whose body couldn't be read as unreadable, not as a web search failure", async () => {
    const { rows } = await startAndWait(testContext(t.db, [fakeProvider("anthropic", () => ({ ...answer("x"), searchError: UNREADABLE_BODY, truncated: true }))]));
    expect(rows.every((r) => r.status === "succeeded" && r.errorType === "unreadable_body")).toBe(true);
    expect(rows[0]?.errorMessage).toBe("Couldn't read sources from the response; Answer cut off at the token limit");
  });

  it("stores a fixed message for a web search error, never the provider's error code", async () => {
    const { rows } = await startAndWait(testContext(t.db, [fakeProvider("anthropic", () => ({ ...answer("x"), searchError: "max_uses_exceeded" }))]));
    expect(rows.every((r) => r.errorType === "web_search_error" && r.errorMessage === "Web search failed")).toBe(true);
  });

  it("marks the run failed when no provider returned an answer", async () => {
    const { run } = await startAndWait(testContext(t.db, [fakeProvider("anthropic", () => httpError(401))]));
    expect(run).toMatchObject({ status: "failed", errorMessage: "No provider returned an answer" });
  });

  it("marks the run failed, not left running, when a stage throws", async () => {
    const boom = { name: "mentions" as const, run: () => Promise.reject(new Error("stage exploded")) };
    const ctx = testContext(t.db, [fakeProvider("anthropic", ok)], { stages: [answersStage, boom] });
    const { run } = await startAndWait(ctx);
    expect(run?.status).toBe("failed");
    expect(run?.finishedAt).not.toBeNull();
  });

  it("stores a fixed message, never the thrown error's text, on a failed run (it can hold SQL params)", async () => {
    const boom = { name: "answers" as const, run: () => Promise.reject(new Error("Failed query: insert … params: secret answer text")) };
    const { run, rows } = await startAndWait(testContext(t.db, [fakeProvider("anthropic", ok)], { stages: [boom] }));
    expect(run?.errorMessage).toBe("Run failed: internal error");
    expect(rows.every((r) => r.errorMessage === "Run failed: internal error")).toBe(true);
  });

  it("stops before the next stage and stays interrupted when the run was ended elsewhere mid-run", async () => {
    let nextCalled = false;
    const interruptedElsewhere = {
      name: "answers" as const,
      run: (_ctx: unknown, runId: string) => {
        interruptUnfinishedRunsFromAnotherProcess(runId);
        return Promise.resolve(NEXT_STAGE);
      },
    };
    const next = {
      name: "mentions" as const,
      run: () => {
        nextCalled = true;
        return Promise.resolve(NEXT_STAGE);
      },
    };
    const { run } = await startAndWait(testContext(t.db, [fakeProvider("anthropic", ok)], { stages: [interruptedElsewhere, next] }));
    expect(nextCalled).toBe(false);
    expect(run?.status).toBe("interrupted");
  });

  it("keeps a run interrupted when a stage throws after the run was ended elsewhere", async () => {
    const boom = {
      name: "answers" as const,
      run: (_ctx: unknown, runId: string) => {
        interruptUnfinishedRunsFromAnotherProcess(runId);
        return Promise.reject(new Error("late failure"));
      },
    };
    const { run } = await startAndWait(testContext(t.db, [fakeProvider("anthropic", ok)], { stages: [boom] }));
    expect(run?.status).toBe("interrupted");
  });

  it("fails only the cell whose result can't be stored; the others finish and the run succeeds", async () => {
    const unstorable = (p: string) => (p.startsWith("Linear vs Jira") ? { ...ok(), raw: { n: 1n } } : ok());
    const { run, rows } = await startAndWait(testContext(t.db, [fakeProvider("anthropic", unstorable)]));
    expect(run?.status).toBe("succeeded");
    expect(rows.filter((r) => r.status === "succeeded")).toHaveLength(7);
    expect(rows.filter((r) => r.status === "failed").map((r) => [r.errorType, r.errorMessage])).toEqual([["store_failed", "Couldn't store the answer"]]);
  });

  it("doesn't overwrite a cell that was finished elsewhere (e.g. failed by the run's catch) while its call ran", async () => {
    const provider = fakeProvider("anthropic", (p) => {
      if (p.startsWith("Linear vs Jira")) {
        t.db.update(answers).set({ status: "failed", errorType: "run_failed" }).where(eq(answers.promptText, p)).run();
      }
      return ok();
    });
    const { rows } = await startAndWait(testContext(t.db, [provider]));
    expect(rows.find((r) => r.promptText.startsWith("Linear vs Jira"))).toMatchObject({ status: "failed", errorType: "run_failed" });
  });

  it("doesn't call the provider for a cell that stopped being queued before its turn", async () => {
    const last = t.db.select().from(prompts).orderBy(desc(prompts.position)).get();
    if (!last) throw new Error("no prompts");
    const provider = fakeProvider("anthropic", () => {
      t.db.update(answers).set({ status: "interrupted" }).where(eq(answers.promptId, last.id)).run();
      return ok();
    });
    const { rows } = await startAndWait(testContext(t.db, [provider]));
    expect(provider.calls).not.toContain(last.text);
    expect(rows.find((r) => r.promptId === last.id)?.status).toBe("interrupted");
  });

  it("marks unfinished cells failed when a stage throws before they ran", async () => {
    const boom = { name: "answers" as const, run: () => Promise.reject(new Error("early")) };
    const { rows } = await startAndWait(testContext(t.db, [fakeProvider("anthropic", ok)], { stages: [boom] }));
    expect(rows.every((r) => r.status === "failed" && r.errorType === "run_failed")).toBe(true);
  });

  it("dedupes citations by normalized URL and tags own, competitor and third-party", async () => {
    const cited = () =>
      answer("Linear", ["https://linear.app/pricing?utm_source=openai", "https://linear.app/pricing/", "https://monday.com/pricing", "https://blog.example.com/x"]);
    const { rows } = await startAndWait(testContext(t.db, [fakeProvider("anthropic", cited)]));
    const list = t.db.select().from(citations).where(eq(citations.answerId, rows[0]?.id ?? "")).orderBy(citations.position).all();
    expect(list.map((c) => [c.normalizedUrl, c.sourceType])).toEqual([
      ["https://linear.app/pricing", "own"],
      ["https://monday.com/pricing", "competitor"],
      ["https://blog.example.com/x", "third_party"],
    ]);
    expect(list[0]?.url).toBe("https://linear.app/pricing?utm_source=openai");
  });

  it("drops a cited URL that isn't http(s)", async () => {
    const { rows } = await startAndWait(testContext(t.db, [fakeProvider("anthropic", () => answer("x", ["javascript:alert(1)"]))]));
    expect(t.db.select().from(citations).where(eq(citations.answerId, rows[0]?.id ?? "")).all()).toEqual([]);
  });

  it("prices each answer from the price table in micro-dollars", async () => {
    const { rows } = await startAndWait(testContext(t.db, [fakeProvider("anthropic", ok)]));
    // Haiku: 1,000 in × $0.10/MTok + 100 out × $0.50/MTok + 1 search × $0.01 = 100 + 50 + 10,000.
    expect(rows[0]?.costMicros).toBe(10_150);
  });

  it("keeps cost unknown (null), never 0, when the search count is unknown", async () => {
    const { rows } = await startAndWait(testContext(t.db, [fakeProvider("anthropic", () => answer("x", [], null))]));
    expect(rows[0]?.costMicros).toBeNull();
  });

  it("keeps a cut-off answer as succeeded but flags it truncated", async () => {
    const { rows } = await startAndWait(testContext(t.db, [fakeProvider("anthropic", () => ({ ...answer("Linear costs"), truncated: true }))]));
    expect(rows[0]).toMatchObject({ status: "succeeded", errorType: "truncated" });
  });

  it("logs an unknown search count as null in the usage row, not 0", async () => {
    const { runId } = await startAndWait(testContext(t.db, [fakeProvider("anthropic", () => answer("x", [], null))]));
    expect(t.db.select().from(usage).where(and(eq(usage.runId, runId), eq(usage.step, "answer"))).all().every((u) => u.searches === null)).toBe(true);
  });

  it("refuses a second run while one is active (409)", () => {
    const ctx = testContext(t.db, [fakeProvider("anthropic", () => answer("x"))]);
    const first = startRun(ctx, t.projectId);
    const second = startRun(ctx, t.projectId);
    expect(first.ok).toBe(true);
    expect(second).toMatchObject({ ok: false, status: 409, code: "run_active" });
    return first.ok ? waitForRun(first.runId) : undefined;
  });

  it("returns 404 for an unknown project", () => {
    expect(startRun(testContext(t.db, [fakeProvider("anthropic", ok)]), "nope")).toMatchObject({ ok: false, status: 404 });
  });

  it("refuses with not_configured and writes no run when the Anthropic key is missing", () => {
    expect(startRun(testContext(t.db, [fakeProvider("openai", ok)]), t.projectId)).toMatchObject({ ok: false, status: 400, code: "not_configured" });
    expect(t.db.select().from(runs).all()).toEqual([]);
  });

  it("refuses with no_prompts when the project has no prompts", () => {
    t.db.delete(prompts).run();
    expect(startRun(testContext(t.db, [fakeProvider("anthropic", ok)]), t.projectId)).toMatchObject({ ok: false, status: 400, code: "no_prompts" });
  });
});

describe("runJob (RF4)", () => {
  it("runs the same runId once when started twice", async () => {
    let count = 0;
    const job = () => {
      count++;
      return Promise.resolve();
    };
    expect(runJob("r1", job, () => undefined)).toBe(true);
    expect(runJob("r1", job, () => undefined)).toBe(false);
    await waitForRun("r1");
    expect(count).toBe(1);
  });
});

describe("interruptUnfinishedRuns", () => {
  it("leaves a run alone while its job is still running in this process (hot reload)", async () => {
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const slow = { name: "answers" as const, run: () => gate.then(() => NEXT_STAGE) };
    const started = startRun(testContext(t.db, [fakeProvider("anthropic", ok)], { stages: [slow] }), t.projectId);
    if (!started.ok) throw new Error("start failed");

    expect(interruptUnfinishedRuns(t.db, "2026-12-05T13:00:00.000Z")).toBe(0);
    expect(t.db.select().from(runs).where(eq(runs.id, started.runId)).get()?.status).not.toBe("interrupted");
    release();
    await waitForRun(started.runId);
  });


  it("marks runs and answers left running by a restart as interrupted, freeing the run lock", async () => {
    const ctx = testContext(t.db, [fakeProvider("anthropic", ok)]);
    // Simulate a crash: the run row and queued answers exist but no job is running.
    const started = startRun({ ...ctx, stages: [] }, t.projectId);
    if (!started.ok) throw new Error("start failed");
    await waitForRun(started.runId);
    t.db.update(runs).set({ status: "running" }).where(eq(runs.id, started.runId)).run();

    interruptUnfinishedRuns(t.db, "2026-12-05T13:00:00.000Z");

    expect(t.db.select().from(runs).where(eq(runs.id, started.runId)).get()?.status).toBe("interrupted");
    expect(t.db.select().from(answers).where(eq(answers.runId, started.runId)).all().every((a) => a.status === "interrupted")).toBe(true);
    expect(startRun(ctx, t.projectId).ok).toBe(true);
  });
});
