import { describe, expect, it } from "vitest";
import { deriveAliases } from "./aliases";
import { type ExtractedClaim, MAX_CLAIMS_PER_ANSWER, verifyClaims } from "./claims";
import { toPlainText } from "./plain-text";

const LINEAR = deriveAliases({ name: "Linear", domain: "linear.app" });

const ANSWER = toPlainText(
  "**Linear** has a free plan.\n\n- **Basic:** costs about $10 per user per month, billed yearly.\n- Linear is SOC 2 Type II compliant.",
);

function claim(overrides: Partial<ExtractedClaim> = {}): ExtractedClaim {
  return {
    text: "Linear Basic costs $10 per user per month.",
    category: "pricing",
    subject: "Linear Basic plan",
    attribute: "price per user per month",
    value: "$10",
    polarity: "affirms",
    qualifiers: ["about", "billed yearly"],
    span: "Basic: costs about $10 per user per month, billed yearly.",
    ...overrides,
  };
}

describe("verifyClaims", () => {
  it("keeps a claim whose span is in the answer, with the span's offsets", () => {
    const { claims, rejected } = verifyClaims(ANSWER, [claim()], LINEAR);
    expect(rejected).toBe(0);
    const c = claims[0];
    expect(c && ANSWER.slice(c.spanStart, c.spanEnd)).toBe("Basic: costs about $10 per user per month, billed yearly.");
  });

  it("finds a span that crossed markdown in the original answer", () => {
    const { claims } = verifyClaims(ANSWER, [claim({ span: "Linear has a free plan." })], LINEAR);
    expect(claims).toHaveLength(1);
  });

  it("rejects and counts a claim whose span isn't in the answer", () => {
    const { claims, rejected } = verifyClaims(ANSWER, [claim({ span: "Basic costs $8 per user per month." }), claim()], LINEAR);
    expect(claims).toHaveLength(1);
    expect(rejected).toBe(1);
  });

  it("rejects a span whose case differs from the answer", () => {
    expect(verifyClaims(ANSWER, [claim({ span: "linear has a free plan." })], LINEAR).rejected).toBe(1);
  });

  it("rejects and counts a claim whose text doesn't name the brand", () => {
    const { claims, rejected } = verifyClaims(ANSWER, [claim({ text: "Basic costs $10 per user per month." }), claim()], LINEAR);
    expect(claims).toHaveLength(1);
    expect(rejected).toBe(1);
  });

  it("accepts a claim that names the brand by its domain or possessive", () => {
    const { claims } = verifyClaims(ANSWER, [claim({ text: "Linear's Basic plan costs $10." }), claim({ text: "linear.app lists Basic at $10." })], LINEAR);
    expect(claims).toHaveLength(2);
  });

  it("merges exact duplicates within an answer, keeping the first", () => {
    const first = claim();
    const again = claim({ span: "Linear has a free plan." });
    const { claims, rejected } = verifyClaims(ANSWER, [first, again], LINEAR);
    expect(claims).toHaveLength(1);
    expect(claims[0]?.span).toBe(first.span);
    expect(rejected).toBe(0);
  });

  it("treats claims that differ only in whitespace or quote style as duplicates", () => {
    const { claims } = verifyClaims(ANSWER, [claim({ text: "Linear’s plan" }), claim({ text: "Linear's  plan" })], LINEAR);
    expect(claims).toHaveLength(1);
  });

  it(`caps an answer at ${String(MAX_CLAIMS_PER_ANSWER)} claims and reports how many were cut`, () => {
    const many = Array.from({ length: 18 }, (_, i) => claim({ text: `Linear fact number ${String(i)}.` }));
    const { claims, capped } = verifyClaims(ANSWER, many, LINEAR);
    expect(claims).toHaveLength(MAX_CLAIMS_PER_ANSWER);
    expect(capped).toBe(3);
  });

  it("doesn't count rejected claims toward the cap", () => {
    const bad = Array.from({ length: 5 }, (_, i) => claim({ text: `Linear bad ${String(i)}`, span: "not in the answer" }));
    const good = Array.from({ length: 15 }, (_, i) => claim({ text: `Linear good ${String(i)}` }));
    const { claims, rejected, capped } = verifyClaims(ANSWER, [...bad, ...good], LINEAR);
    expect(claims).toHaveLength(15);
    expect(rejected).toBe(5);
    expect(capped).toBe(0);
  });

  it("trims qualifiers and drops blank or repeated ones", () => {
    const { claims } = verifyClaims(ANSWER, [claim({ qualifiers: [" about ", "", "about", "billed yearly"] })], LINEAR);
    expect(claims[0]?.qualifiers).toEqual(["about", "billed yearly"]);
  });
});
