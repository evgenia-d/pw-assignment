import { and, asc, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAX_THIRD_PARTY_PER_GROUP } from "@/domain/evidence";
import { claimGroups, groupSources, runs, snapshots } from "@/server/db/schema";
import { waitForRun } from "@/server/runs/registry";
import { startRun } from "@/server/runs/runner";
import { groupByValue, lineClaims } from "@/server/testing/check-fakes";
import { type FakeResponse, linearRoutes, testPageFetcher } from "@/server/testing/fetch-fakes";
import { type TestDb, answer, fakeCheckLlm, fakeProvider, seededTestDb, stepOf, testContext } from "@/server/testing/helpers";
import { evidenceStage } from "./evidence";

let t: TestDb;
beforeEach(() => {
  t = seededTestDb();
});
afterEach(() => {
  t.close();
});

const PRICE_PROMPT = "How much does Linear cost per user?";
const OWN_PAGES = 15;

const REVIEWS = "https://reviews.example/linear-pricing";
const BLOG = "https://blog.example/linear";
const FORUM = "https://forum.example/t/linear";
const JS_ONLY = "https://js-only.example/linear";
/** Already in normalized form (no trailing slash), as snapshots store it. */
const METADATA = "http://169.254.169.254/latest/meta-data";
/** Cited fourth by the $8 answer: over the cap, so never fetched. */
const OVER_CAP = "https://over-cap.example/linear";

const longHtml = (text: string) => `<html><body><main><p>${text}</p><p>${"Plans, seats and billing details for software teams. ".repeat(6)}</p></main></body></html>`;

/** Third-party pages (robots.txt missing = allowed) on top of the saved Linear pages. */
const ROUTES: Record<string, FakeResponse> = linearRoutes({
  "https://reviews.example/robots.txt": { status: 404 },
  "https://blog.example/robots.txt": { status: 404 },
  "https://forum.example/robots.txt": { status: 404 },
  "https://js-only.example/robots.txt": { status: 404 },
  [REVIEWS]: { body: longHtml("Linear Basic is $10 per user per month, billed yearly.") },
  [BLOG]: { body: longHtml("We pay $8 a seat for Linear.") },
  [FORUM]: { body: longHtml("Linear costs about $8.") },
  [JS_ONLY]: { body: "<html><body><div id='root'></div><p>Loading…</p></body></html>" },
});

/** Anthropic: $10, cites /pricing (with utm) and three third-party pages. OpenAI: $8, cites four third-party pages. */
function anthropicReply(prompt: string) {
  if (prompt !== PRICE_PROMPT) return answer("Linear has a free plan.");
  return answer("Linear Basic costs $10 per user per month.", ["https://linear.app/pricing?utm_source=anthropic", REVIEWS, METADATA, JS_ONLY]);
}
function openaiReply(prompt: string) {
  if (prompt !== PRICE_PROMPT) return answer("Linear has a free plan.");
  return answer("Linear Basic costs $8 per user per month.", [BLOG, `${REVIEWS}#plans`, FORUM, OVER_CAP]);
}

async function run(routes = ROUTES, providers = [fakeProvider("anthropic", anthropicReply), fakeProvider("openai", openaiReply)]) {
  const { transport, fetcher } = testPageFetcher(routes);
  const checkLlm = fakeCheckLlm((request) => (stepOf(request) === "extract" ? lineClaims(request) : groupByValue(request)));
  const ctx = testContext(t.db, providers, { checkLlm, openPageFetcher: () => fetcher });
  const started = startRun(ctx, t.projectId);
  if (!started.ok) throw new Error(started.code);
  await waitForRun(started.runId);
  return { ctx, transport, runId: started.runId };
}

function snapshotRows(runId: string) {
  return t.db.select().from(snapshots).where(eq(snapshots.runId, runId)).all();
}

function snapshotOf(runId: string, normalizedUrl: string) {
  const row = t.db.select().from(snapshots).where(and(eq(snapshots.runId, runId), eq(snapshots.normalizedUrl, normalizedUrl))).get();
  if (!row) throw new Error(`no snapshot for ${normalizedUrl}`);
  return row;
}

/** The group whose canonical text names `value`, with its sources in position order. */
function sourcesOf(runId: string, value: string) {
  const group = t.db.select().from(claimGroups).where(eq(claimGroups.runId, runId)).all().find((g) => g.canonicalText.includes(value));
  if (!group) throw new Error(`no group for ${value}`);
  return t.db
    .select({ url: snapshots.normalizedUrl, tier: groupSources.tier, citedByCount: groupSources.citedByCount, verdict: groupSources.verdict })
    .from(groupSources)
    .innerJoin(snapshots, eq(snapshots.id, groupSources.snapshotId))
    .where(eq(groupSources.groupId, group.id))
    .orderBy(asc(groupSources.position))
    .all();
}

describe("evidence stage", () => {
  it("stores one snapshot per page: every own page plus the cited pages", async () => {
    const { runId } = await run();
    const rows = snapshotRows(runId);
    expect(rows.filter((r) => r.sourceType === "own")).toHaveLength(OWN_PAGES);
    expect(rows.filter((r) => r.sourceType !== "own").map((r) => r.normalizedUrl).sort()).toEqual([BLOG, FORUM, JS_ONLY, METADATA, REVIEWS].sort());
    expect(t.db.select().from(runs).where(eq(runs.id, runId)).get()?.status).toBe("succeeded");
  });

  it("fetches each page once, however many groups and answers cite it", async () => {
    const { transport } = await run();
    const hrefs = transport.requests.map((r) => r.url.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("stores the normalized page text with its fetch time (RF1: /pricing keeps $10 and $16)", async () => {
    const { runId } = await run();
    const pricing = snapshotOf(runId, "https://linear.app/pricing");
    expect(pricing).toMatchObject({ status: "ok", httpStatus: 200, truncated: false, fetchedAt: "2026-12-05T12:00:00.000Z", unavailableReason: null });
    expect(pricing.text).toContain("$10 per user/month");
    expect(pricing.text).toContain("$16 per user/month");
  });

  it("merges an own-site citation with tracking params into the configured own page", async () => {
    const { runId } = await run();
    expect(snapshotRows(runId).filter((r) => r.normalizedUrl.startsWith("https://linear.app/pricing"))).toHaveLength(1);
    expect(sourcesOf(runId, "$10")[0]).toEqual({ url: "https://linear.app/pricing", tier: "own", citedByCount: 1, verdict: null });
  });

  it("checks every group against all own pages, then its own cited third-party pages", async () => {
    const { runId } = await run();
    const ten = sourcesOf(runId, "$10");
    expect(ten.slice(0, OWN_PAGES).every((s) => s.tier === "own")).toBe(true);
    expect(ten.slice(OWN_PAGES)).toEqual([
      { url: REVIEWS, tier: "third_party", citedByCount: 1, verdict: null },
      { url: METADATA, tier: "third_party", citedByCount: 1, verdict: null },
      { url: JS_ONLY, tier: "third_party", citedByCount: 1, verdict: null },
    ]);
    const free = sourcesOf(runId, "available");
    expect(free).toHaveLength(OWN_PAGES);
  });

  it(`keeps at most ${String(MAX_THIRD_PARTY_PER_GROUP)} third-party pages per group`, async () => {
    const { runId } = await run();
    const eight = sourcesOf(runId, "$8").filter((s) => s.tier === "third_party");
    expect(eight.map((s) => s.url)).toEqual([BLOG, REVIEWS, FORUM]);
    expect(snapshotRows(runId).some((r) => r.normalizedUrl === OVER_CAP)).toBe(false);
  });

  it("marks a cited private address unavailable without connecting to it", async () => {
    const { runId, transport } = await run();
    expect(snapshotOf(runId, METADATA)).toMatchObject({ status: "unavailable", unavailableReason: "private_address", text: null });
    expect(transport.requests.some((r) => r.url.hostname === "169.254.169.254")).toBe(false);
  });

  it("marks a near-empty (JS-rendered) page unavailable instead of storing its scraps", async () => {
    const { runId } = await run();
    expect(snapshotOf(runId, JS_ONLY)).toMatchObject({ status: "unavailable", unavailableReason: "near_empty", text: null, httpStatus: 200 });
  });

  it("stores the reason when an own page can't be fetched, and still checks the rest", async () => {
    const routes = { ...ROUTES, "https://linear.app/about": { status: 503 } };
    const { runId } = await run(routes);
    expect(snapshotOf(runId, "https://linear.app/about")).toMatchObject({ status: "unavailable", unavailableReason: "http_error", httpStatus: 503 });
    expect(snapshotOf(runId, "https://linear.app/pricing").status).toBe("ok");
    expect(t.db.select().from(runs).where(eq(runs.id, runId)).get()?.status).toBe("succeeded");
  });

  it("stores a cited page too deeply nested to read as unreadable, and the run still succeeds", async () => {
    const { runId } = await run({ ...ROUTES, [REVIEWS]: { body: `<html><body>${"<span>".repeat(200_000)}x</body></html>` } });
    expect(snapshotOf(runId, REVIEWS)).toMatchObject({ status: "unavailable", unavailableReason: "unreadable", text: null });
    expect(t.db.select().from(runs).where(eq(runs.id, runId)).get()?.status).toBe("succeeded");
  });

  it("fetches nothing when the run has no claims", async () => {
    const { runId, transport } = await run(ROUTES, [fakeProvider("anthropic", () => answer("Jira is a solid pick."))]);
    expect(transport.requests).toHaveLength(0);
    expect(snapshotRows(runId)).toHaveLength(0);
  });

  it("re-running the stage replaces the run's snapshots and sources instead of adding to them", async () => {
    const { ctx, runId } = await run();
    const before = snapshotRows(runId).length;
    t.db.update(runs).set({ status: "running" }).where(eq(runs.id, runId)).run();
    await evidenceStage.run(ctx, runId);
    expect(snapshotRows(runId)).toHaveLength(before);
    expect(sourcesOf(runId, "$10")).toHaveLength(OWN_PAGES + 3);
  });

  it("doesn't fetch or write for a run that has already ended", async () => {
    const { ctx, runId, transport } = await run();
    const requests = transport.requests.length;
    t.db.delete(snapshots).where(eq(snapshots.runId, runId)).run();
    await evidenceStage.run(ctx, runId);
    expect(transport.requests).toHaveLength(requests);
    expect(snapshotRows(runId)).toHaveLength(0);
  });
});
