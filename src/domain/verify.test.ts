import { describe, expect, it } from "vitest";
import { toPlainText } from "./plain-text";
import { findExact, normalizeText } from "./verify";

describe("normalizeText", () => {
  it("turns curly quotes into straight ones", () => {
    expect(normalizeText("“Linear” ‘Basic’")).toBe(`"Linear" 'Basic'`);
  });

  it("turns en, em and minus dashes into a hyphen", () => {
    expect(normalizeText("2–3 — a − b")).toBe("2-3 - a - b");
  });

  it("turns a non-breaking space into a space", () => {
    expect(normalizeText("$10 per user")).toBe("$10 per user");
  });

  it("applies NFKC (ligatures, full-width digits)", () => {
    expect(normalizeText("ﬁle １０")).toBe("file 10");
  });

  it("collapses runs of spaces and tabs, keeps one line break, trims", () => {
    expect(normalizeText("  Basic \t $10 \n\n\n  Billed yearly  ")).toBe("Basic $10\nBilled yearly");
  });
});

describe("findExact", () => {
  const page = "Basic\n$10 per user/month\nBilled yearly";

  it("finds an exact substring and returns its offsets", () => {
    const hit = findExact("Linear costs $10 per user.", "$10 per user");
    expect(hit).toEqual({ start: 13, end: 25 });
  });

  it("is case-sensitive", () => {
    expect(findExact("Linear costs $10 per user.", "linear costs $10")).toBeNull();
  });

  it("returns null for text that isn't there", () => {
    expect(findExact("Linear costs $10 per user.", "Linear costs $8 per user")).toBeNull();
  });

  it("returns null for an empty or blank needle", () => {
    expect(findExact("Linear", "")).toBeNull();
    expect(findExact("Linear", "  \n ")).toBeNull();
  });

  it("matches a line break in the text with a space in the needle", () => {
    const hit = findExact(page, "$10 per user/month Billed yearly");
    expect(hit && page.slice(hit.start, hit.end)).toBe("$10 per user/month\nBilled yearly");
  });

  it("matches curly quotes in the text with straight ones in the needle, offsets in the original", () => {
    const text = "Linear’s Basic plan costs $10.";
    const hit = findExact(text, "Linear's Basic plan");
    expect(hit).toEqual({ start: 0, end: 19 });
    expect(text.slice(hit?.start, hit?.end)).toBe("Linear’s Basic plan");
  });

  it("matches an NBSP in the text with a space in the needle", () => {
    const text = "Costs $10 per user.";
    const hit = findExact(text, "$10 per user");
    expect(hit && text.slice(hit.start, hit.end)).toBe("$10 per user");
  });

  it("maps offsets back through a character NFKC expands", () => {
    const text = "The ﬁrst plan is Free.";
    const hit = findExact(text, "plan is Free");
    expect(hit && text.slice(hit.start, hit.end)).toBe("plan is Free");
  });

  it("ignores whitespace at the needle's ends", () => {
    const hit = findExact("Linear costs $10 per user.", "  costs $10 ");
    expect(hit).toEqual({ start: 7, end: 16 });
  });

  it("finds a span that crossed markdown in the answer once it is plain text", () => {
    const plain = toPlainText("**Linear** costs *$10* per user.");
    expect(findExact(plain, "Linear costs $10 per user")).toEqual({ start: 0, end: 25 });
  });

  it("keeps offsets right after an emoji (a character outside the BMP)", () => {
    const text = "\u{1F680} Linear costs $8 per user. More text.";
    const hit = findExact(text, "Linear costs $8 per user.");
    expect(hit && text.slice(hit.start, hit.end)).toBe("Linear costs $8 per user.");
  });

  it("finds a span that ends the text after emoji", () => {
    const text = "\u{1F680}\u{1F680} Linear costs $8 per user.";
    const hit = findExact(text, "Linear costs $8 per user.");
    expect(hit && text.slice(hit.start, hit.end)).toBe("Linear costs $8 per user.");
  });

  it("matches a needle that contains an emoji", () => {
    const text = "Ship it \u{1F680} with Linear today.";
    const hit = findExact(text, "\u{1F680} with Linear");
    expect(hit && text.slice(hit.start, hit.end)).toBe("\u{1F680} with Linear");
  });

  it("returns the first occurrence", () => {
    expect(findExact("a b a b", "a b")).toEqual({ start: 0, end: 3 });
  });
});
