import { describe, expect, it } from "vitest";
import { type CitedPage, MAX_CITED_JUDGE_CHARS, MAX_PAGE_BYTES, MAX_THIRD_PARTY_PER_GROUP, UNAVAILABLE_REASON_LABELS, checkedChars, citedByCounts, judgedText, planEvidence, snapshotFromPage } from "./evidence";
import { MAX_PAGE_CHARS, MIN_PAGE_CHARS } from "./html-to-text";
import { normalizeUrl } from "./url";

function cite(answerId: string, url: string, sourceType: CitedPage["sourceType"] = "third_party"): CitedPage {
  return { answerId, url, normalizedUrl: normalizeUrl(url) ?? url, sourceType };
}

const OWN = ["https://linear.app/pricing", "https://linear.app/docs/billing-and-plans"];

describe("planEvidence", () => {
  it("fetches nothing when the run has no claim groups", () => {
    expect(planEvidence({ ownUrls: OWN, groups: [] })).toEqual({ pages: [], groups: [] });
  });

  it("checks every group against the own pages, in the configured order", () => {
    const plan = planEvidence({ ownUrls: OWN, groups: [{ groupId: "g1", citations: [] }, { groupId: "g2", citations: [] }] });
    expect(plan.pages.map((p) => p.normalizedUrl)).toEqual(OWN);
    expect(plan.pages.every((p) => p.sourceType === "own")).toBe(true);
    for (const g of plan.groups) {
      expect(g.sources).toEqual([
        { normalizedUrl: OWN[0], tier: "own", citedByCount: 0 },
        { normalizedUrl: OWN[1], tier: "own", citedByCount: 0 },
      ]);
    }
  });

  it("checks only the configured own pages: an own-site page an answer cited isn't added", () => {
    const plan = planEvidence({
      ownUrls: OWN,
      groups: [{ groupId: "g1", citations: [cite("a1", "https://linear.app/changelog", "own"), cite("a1", "https://linear.app/pricing?sid=abc", "own")] }],
    });
    expect(plan.pages.map((p) => p.normalizedUrl)).toEqual(OWN);
    expect(plan.groups[0]?.sources.map((s) => s.normalizedUrl)).toEqual(OWN);
  });

  it("counts a configured page cited with tracking params as the same own page", () => {
    const plan = planEvidence({
      ownUrls: OWN,
      groups: [{ groupId: "g1", citations: [cite("a1", "https://linear.app/pricing/?utm_source=openai#basic", "own")] }],
    });
    expect(plan.pages).toHaveLength(2);
    expect(plan.pages[0]?.url).toBe("https://linear.app/pricing");
    expect(plan.groups[0]?.sources[0]).toEqual({ normalizedUrl: OWN[0], tier: "own", citedByCount: 1 });
  });

  it("counts an own-site citation with another query parameter toward the configured page at that path", () => {
    const plan = planEvidence({
      ownUrls: OWN,
      groups: [{ groupId: "g1", citations: [cite("a1", "https://linear.app/pricing?sid=abc", "own"), cite("a2", "https://linear.app/pricing", "own")] }],
    });
    expect(plan.pages).toHaveLength(2);
    expect(plan.groups[0]?.sources[0]).toEqual({ normalizedUrl: OWN[0], tier: "own", citedByCount: 2 });
  });

  it(`keeps at most ${String(MAX_THIRD_PARTY_PER_GROUP)} third-party pages per group, most-cited first, ties in first-cited order`, () => {
    const plan = planEvidence({
      ownUrls: [],
      groups: [
        {
          groupId: "g1",
          citations: [
            cite("a1", "https://one.example/a"),
            cite("a1", "https://two.example/b"),
            cite("a2", "https://three.example/c"),
            cite("a2", "https://two.example/b"),
            cite("a3", "https://four.example/d"),
          ],
        },
      ],
    });
    expect(plan.groups[0]?.sources).toEqual([
      { normalizedUrl: "https://two.example/b", tier: "third_party", citedByCount: 2 },
      { normalizedUrl: "https://one.example/a", tier: "third_party", citedByCount: 1 },
      { normalizedUrl: "https://three.example/c", tier: "third_party", citedByCount: 1 },
    ]);
    expect(plan.pages.map((p) => p.normalizedUrl)).not.toContain("https://four.example/d");
  });

  it("counts distinct answers, not repeated citations of one answer", () => {
    const plan = planEvidence({
      ownUrls: [],
      groups: [{ groupId: "g1", citations: [cite("a1", "https://one.example/a"), cite("a1", "https://one.example/a#x")] }],
    });
    expect(plan.groups[0]?.sources[0]?.citedByCount).toBe(1);
  });

  it("checks a competitor's page as third-party evidence and keeps its source type", () => {
    const plan = planEvidence({
      ownUrls: [],
      groups: [{ groupId: "g1", citations: [cite("a1", "https://www.atlassian.com/software/jira", "competitor")] }],
    });
    expect(plan.groups[0]?.sources[0]?.tier).toBe("third_party");
    expect(plan.pages[0]?.sourceType).toBe("competitor");
  });

  it("lists a page cited by two groups once, so it is fetched once", () => {
    const shared = "https://reviews.example/linear";
    const plan = planEvidence({
      ownUrls: OWN,
      groups: [
        { groupId: "g1", citations: [cite("a1", shared)] },
        { groupId: "g2", citations: [cite("a2", `${shared}?utm_medium=x`)] },
      ],
    });
    expect(plan.pages.filter((p) => p.normalizedUrl === shared)).toHaveLength(1);
    expect(plan.groups.map((g) => g.sources.at(-1)?.normalizedUrl)).toEqual([shared, shared]);
  });

  it("checks a page on the own list as own even when a citation tagged it third-party", () => {
    const plan = planEvidence({ ownUrls: OWN, groups: [{ groupId: "g1", citations: [cite("a1", OWN[0] ?? "")] }] });
    expect(plan.groups[0]?.sources.map((s) => s.tier)).toEqual(["own", "own"]);
    expect(plan.groups[0]?.sources[0]?.citedByCount).toBe(1);
  });

  it("drops a configured URL that isn't http(s)", () => {
    const plan = planEvidence({ ownUrls: ["ftp://linear.app/x", ...OWN], groups: [{ groupId: "g1", citations: [] }] });
    expect(plan.pages.map((p) => p.normalizedUrl)).toEqual(OWN);
  });
});

describe("snapshotFromPage", () => {
  const AT = "2026-12-05T12:00:00.000Z";
  const ok = (body: string) => ({ ok: true as const, finalUrl: "https://linear.app/pricing", httpStatus: 200, contentType: "text/html", body });
  const readable = `<html><body><p>${"Linear Basic costs $10 per user per month, billed yearly. ".repeat(5)}</p></body></html>`;

  it("stores the page's normalized text with its fetch time", () => {
    expect(snapshotFromPage(ok(readable), AT)).toMatchObject({ status: "ok", httpStatus: 200, contentType: "text/html", truncated: false, fetchedAt: AT, finalUrl: "https://linear.app/pricing" });
    expect(snapshotFromPage(ok(readable), AT).text).toContain("$10 per user per month");
  });

  it(`marks a page with under ${String(MIN_PAGE_CHARS)} characters of text near-empty, without storing the scraps`, () => {
    expect(snapshotFromPage(ok("<html><body><div id='root'></div><p>Loading…</p></body></html>"), AT)).toMatchObject({ status: "unavailable", unavailableReason: "near_empty", text: null });
  });

  it("marks a page too deeply nested to read unreadable instead of throwing", () => {
    expect(snapshotFromPage(ok(`<html><body>${"<span>".repeat(5_000)}x</body></html>`), AT)).toMatchObject({ status: "unavailable", unavailableReason: "unreadable", text: null });
  });

  it("keeps a failed fetch's reason, status and final URL", () => {
    const failed = { ok: false as const, reason: "http_error" as const, httpStatus: 503, finalUrl: "https://linear.app/about" };
    expect(snapshotFromPage(failed, AT)).toEqual({ status: "unavailable", unavailableReason: "http_error", httpStatus: 503, finalUrl: "https://linear.app/about", contentType: null, text: null, truncated: false, fetchedAt: AT });
  });
});

describe("UNAVAILABLE_REASON_LABELS", () => {
  it("states the size cap from the constant the fetcher uses", () => {
    expect(UNAVAILABLE_REASON_LABELS.too_large).toBe(`page over ${String(MAX_PAGE_BYTES / 1024 / 1024)} MB`);
  });
});

describe("judgedText", () => {
  const long = "a".repeat(MAX_CITED_JUDGE_CHARS + 500);

  it("gives the judge only the first 15,000 characters of a cited third-party page", () => {
    expect(judgedText(long, "third_party")).toBe("a".repeat(MAX_CITED_JUDGE_CHARS));
  });

  it("gives the judge an own page whole", () => {
    expect(judgedText(long, "own")).toBe(long);
  });

  it("leaves a short third-party page whole", () => {
    expect(judgedText("Linear Basic costs $10 per user per month.", "third_party")).toBe("Linear Basic costs $10 per user per month.");
  });

  it("never cuts a word or number in two: \"$10\" across the cap is left out whole, not sent as \"$1\"", () => {
    // "w " × 7,493 + "Basic costs " puts "$1" at 14,998–14,999 and its "0" at 15,000, just past the cap.
    const head = "w ".repeat((MAX_CITED_JUDGE_CHARS - 14) / 2);
    const text = `${head}Basic costs $10 per user.`;
    expect(text.indexOf("$10") + 2).toBe(MAX_CITED_JUDGE_CHARS);
    const judged = judgedText(text, "third_party");
    expect(text.startsWith(judged)).toBe(true);
    expect(judged).not.toContain("$1");
    expect(judged.endsWith("costs")).toBe(true);
  });

  it("never ends on half of a surrogate pair", () => {
    const text = `${"a".repeat(MAX_CITED_JUDGE_CHARS - 1)}😀 tail`;
    expect(judgedText(text, "third_party")).toBe("a".repeat(MAX_CITED_JUDGE_CHARS - 1));
  });
});

describe("checkedChars", () => {
  it("is the third-party cap when a cited page is longer than it", () => {
    expect(checkedChars("third_party", MAX_CITED_JUDGE_CHARS + 1, false)).toBe(MAX_CITED_JUDGE_CHARS);
    expect(checkedChars("third_party", MAX_PAGE_CHARS, true)).toBe(MAX_CITED_JUDGE_CHARS);
  });

  it("is the stored-text cap for an own page cut when it was fetched", () => {
    expect(checkedChars("own", MAX_PAGE_CHARS, true)).toBe(MAX_PAGE_CHARS);
  });

  it("is null when the whole page was checked", () => {
    expect(checkedChars("own", 9_000, false)).toBeNull();
    expect(checkedChars("third_party", MAX_CITED_JUDGE_CHARS, false)).toBeNull();
  });
});

describe("citedByCounts", () => {
  it("counts distinct answers per page: own pages by URL or path, third-party pages by exact URL", () => {
    const citations = [
      { answerId: "a1", normalizedUrl: "https://linear.app/pricing?sid=x" },
      { answerId: "a2", normalizedUrl: "https://linear.app/pricing" },
      { answerId: "a2", normalizedUrl: "https://g2.com/linear" },
      { answerId: "a3", normalizedUrl: "https://g2.com/linear?page=2" },
    ];
    const sources = [
      { normalizedUrl: "https://linear.app/pricing", tier: "own" as const },
      { normalizedUrl: "https://g2.com/linear", tier: "third_party" as const },
    ];
    expect(citedByCounts(citations, sources)).toEqual([2, 1]);
  });
});
