import { asc, eq, inArray } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type ClaimGroupView, claimsResponseSchema, snapshotResponseSchema } from "@/contract/claims";
import type { Db } from "@/server/db/client";
import { claimGroups, prompts, quotes, runs, snapshots } from "@/server/db/schema";
import { waitForRun } from "@/server/runs/registry";
import { startRun } from "@/server/runs/runner";
import { groupByValue, judgeBasicPrice, lineClaims } from "@/server/testing/check-fakes";
import { NOW, type TestDb, answer, fakeCheckLlm, fakeProvider, seededTestDb, stepOf, testContext } from "@/server/testing/helpers";
import { GET as getSnapshotRoute } from "../../../snapshots/[id]/route";
import { GET } from "./route";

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

const PRICE_PROMPT = "How much does Linear cost per user?";

const get = async (id = t.projectId) => GET(new Request("http://localhost/x"), { params: Promise.resolve({ id }) });
const claimsBody = async () => claimsResponseSchema.parse(await (await get()).json());
const snapshot = async (id: string) => getSnapshotRoute(new Request("http://localhost/x"), { params: Promise.resolve({ id }) });

/**
 * Claude says Basic is $10 (true per the saved /pricing page) and cites a review site; GPT says $8 (wrong).
 * Other prompts: "Linear has a free plan." (no price, so the judge says nothing → Inconclusive).
 */
async function runOnce(judge: Parameters<typeof fakeCheckLlm>[0] = (request) => {
  const step = stepOf(request);
  return step === "extract" ? lineClaims(request) : step === "group" ? groupByValue(request) : judgeBasicPrice(request);
}) {
  const ctx = testContext(t.db, [
    fakeProvider("anthropic", (p) => (p === PRICE_PROMPT ? answer("Linear Basic costs $10 per user per month.", ["https://linear.app/pricing?utm_source=x", "https://reviews.example/linear"]) : answer("Linear has a free plan."))),
    fakeProvider("openai", (p) => (p === PRICE_PROMPT ? answer("Linear Basic costs $8 per user per month.", ["https://reviews.example/linear"]) : answer("Linear has a free plan."))),
  ], { checkLlm: fakeCheckLlm(judge) });
  const started = startRun(ctx, t.projectId);
  if (!started.ok) throw new Error(started.code);
  await waitForRun(started.runId);
  return started.runId;
}

const byAi = (groups: ClaimGroupView[], value: string) => {
  const found = groups.find((x) => x.aiStatement === value);
  if (!found) throw new Error(`no group saying ${value}`);
  return found;
};

describe("GET /api/projects/:id/claims", () => {
  it("returns 404 for an unknown project", async () => {
    expect((await get("nope")).status).toBe(404);
  });

  it("returns no run and no groups before the first run", async () => {
    expect(await claimsBody()).toMatchObject({ run: null, groups: [], brand: { name: "Linear", domain: "linear.app" } });
  });

  it("returns each group with its outcome, counts and the models that answered", async () => {
    const runId = await runOnce();
    const body = await claimsBody();
    expect(body.run?.id).toBe(runId);
    expect(body.providers.map((p) => p.provider)).toEqual(["anthropic", "openai"]);
    const right = byAi(body.groups, "$10");
    const wrong = byAi(body.groups, "$8");
    expect(right).toMatchObject({ status: "confirmed", category: "pricing", mentions: { total: 1, byProvider: { anthropic: 1 } } });
    expect(wrong).toMatchObject({ status: "conflicting", mentions: { total: 1, byProvider: { openai: 1 } } });
    // "free plan" claims: 16 answers, no price for the judge to read.
    const free = byAi(body.groups, "Linear: available."); // "available" isn't in the answer's sentence
    expect(free).toMatchObject({ status: "inconclusive", decidedBy: [] });
    expect(free.mentions.total).toBe(14);
  });

  it("lists the own page that decided a conflict, with a verified quote and source value", async () => {
    await runOnce();
    const wrong = byAi((await claimsBody()).groups, "$8");
    const decider = wrong.sources.find((s) => s.id === wrong.decidedBy[0]);
    expect(decider).toMatchObject({ tier: "own", url: "https://linear.app/pricing", verdict: "contradicts" });
    expect(decider?.sourceValue).toMatch(/^\$10/);
    expect(decider?.quotes[0]?.text).toMatch(/^Basic\n\$10/);
  });

  it("gives each mention the answer sentence by offsets and the checked pages it cites", async () => {
    await runOnce();
    const right = byAi((await claimsBody()).groups, "$10");
    expect(right.claimMentions).toEqual([
      expect.objectContaining({ provider: "anthropic", promptText: PRICE_PROMPT, sentence: "Linear Basic costs $10 per user per month.", cites: [{ url: "https://linear.app/pricing?utm_source=x" }, { url: "https://reviews.example/linear" }] }),
    ]);
  });

  it("lists a group's mentions in prompt order, then model order", async () => {
    await runOnce();
    const free = (await claimsBody()).groups.find((x) => x.canonicalText === "Linear: available.");
    if (!free) throw new Error("no free-plan group");
    const order = t.db.select({ text: prompts.text }).from(prompts).where(eq(prompts.projectId, t.projectId)).orderBy(asc(prompts.position)).all().map((p) => p.text);
    const expected = order.filter((text) => text !== PRICE_PROMPT).flatMap((promptText) => [{ promptText, provider: "anthropic" }, { promptText, provider: "openai" }]);
    expect(free.claimMentions.map((m) => ({ promptText: m.promptText, provider: m.provider }))).toEqual(expected);
  });

  it("hides a stored quote whose offsets no longer match the page, and the verdict it carried", async () => {
    await runOnce();
    const wrong = byAi((await claimsBody()).groups, "$8");
    const sourceId = wrong.decidedBy[0] ?? "";
    t.db.update(quotes).set({ start: 0 }).where(eq(quotes.groupSourceId, sourceId)).run();
    const after = byAi((await claimsBody()).groups, "$8");
    expect(after.sources.find((s) => s.id === sourceId)).toMatchObject({ quotes: [], verdict: "nothing_relevant", sourceValue: null, rationale: null });
    expect(after.status).not.toBe("conflicting");
  });

  it("hides a cited-page quote past the first 15,000 characters (the judge never read it)", async () => {
    await runOnce();
    const late = "Linear Basic costs $10 per user per month, billed yearly.";
    const text = `${"Linear review. ".repeat(1_100)}${late}`;
    const start = text.indexOf(late);
    expect(start).toBeGreaterThan(15_000);
    t.db.update(snapshots).set({ status: "ok", unavailableReason: null, text }).where(eq(snapshots.normalizedUrl, "https://reviews.example/linear")).run();
    const source = byAi((await claimsBody()).groups, "$10").sources.find((s) => s.url.includes("reviews.example"));
    if (!source) throw new Error("no reviews.example source");
    t.db.insert(quotes).values({ groupSourceId: source.id, text: late, label: "supports", start, end: start + late.length, position: 9 }).run();
    const after = byAi((await claimsBody()).groups, "$10").sources.find((s) => s.id === source.id);
    expect(after?.quotes.map((q) => q.text)).not.toContain(late);
    expect(after?.verdict).not.toBe("supports");
  });

  it("shows a group whose check failed as Couldn't check with its reason", async () => {
    await runOnce((request) => {
      const step = stepOf(request);
      if (step === "extract") return lineClaims(request);
      if (step === "group") return groupByValue(request);
      return /\$8/.test(request.prompt) ? new Error("judge down") : judgeBasicPrice(request);
    });
    const wrong = byAi((await claimsBody()).groups, "$8");
    expect(wrong).toMatchObject({ status: "check_failed", decidedBy: [] });
    expect(wrong.checkError).toBeTruthy();
  });

  it("says how much of each page was checked: the first 15,000 characters of a long cited page, own pages whole", async () => {
    await runOnce();
    t.db.update(snapshots).set({ status: "ok", unavailableReason: null, text: "Linear review. ".repeat(1_400) }).where(eq(snapshots.normalizedUrl, "https://reviews.example/linear")).run();
    const sources = byAi((await claimsBody()).groups, "$10").sources;
    expect(sources.find((s) => s.url.includes("reviews.example"))?.checkedChars).toBe(15_000);
    expect(sources.find((s) => s.url.includes("linear.app/pricing"))?.checkedChars).toBeNull();
  });

  it("totals the run's rejected claims and dropped quotes for the footer", async () => {
    const runId = await runOnce();
    t.db.update(runs).set({ claimsRejected: 2 }).where(eq(runs.id, runId)).run();
    const ids = t.db.select({ id: claimGroups.id }).from(claimGroups).where(eq(claimGroups.runId, runId)).all().map((r) => r.id);
    t.db.update(claimGroups).set({ quotesDropped: 1 }).where(inArray(claimGroups.id, ids.slice(0, 3))).run();
    expect((await claimsBody()).run).toMatchObject({ claimsRejected: 2, quotesDropped: 3 });
  });
});

describe("GET /api/snapshots/:id", () => {
  it("returns 404 for an unknown snapshot", async () => {
    expect((await snapshot("nope")).status).toBe(404);
  });

  it("returns the stored text the quotes were verified against, and the fetch time", async () => {
    await runOnce();
    const wrong = byAi((await claimsBody()).groups, "$8");
    const decider = wrong.sources.find((s) => s.id === wrong.decidedBy[0]);
    const body = snapshotResponseSchema.parse(await (await snapshot(decider?.snapshotId ?? "")).json());
    expect(body).toMatchObject({ fetchedAt: NOW, unavailableReason: null });
    for (const q of decider?.quotes ?? []) expect(body.text?.slice(q.start, q.end)).toBe(q.text);
  });

  it("returns no text and the reason for a page that couldn't be read", async () => {
    const runId = await runOnce();
    const id = t.db.insert(snapshots).values({ runId, url: "https://blocked.example/", normalizedUrl: "https://blocked.example/", sourceType: "third_party", status: "unavailable", unavailableReason: "robots", fetchedAt: NOW }).returning({ id: snapshots.id }).get().id;
    expect(snapshotResponseSchema.parse(await (await snapshot(id)).json())).toMatchObject({ text: null, unavailableReason: "robots" });
  });
});
