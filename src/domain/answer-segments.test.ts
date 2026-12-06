import { describe, expect, it } from "vitest";
import { answerSegments } from "./answer-segments";

const join = (segments: { text: string }[]) => segments.map((s) => s.text).join("");

describe("answerSegments", () => {
  it("covers the whole text in order", () => {
    const text = "Linear costs $8. Jira costs more.";
    const segments = answerSegments(text, { brand: [{ start: 0, end: 6 }], underlines: [{ start: 0, end: 16, kind: "conflicting" }] });
    expect(join(segments)).toBe(text);
  });

  it("marks the brand inside an underlined claim without breaking the underline", () => {
    const segments = answerSegments("Linear costs $8.", { brand: [{ start: 0, end: 6 }], underlines: [{ start: 0, end: 16, kind: "conflicting" }] });
    expect(segments).toEqual([
      { text: "Linear", brand: true, underline: "conflicting", marker: null },
      { text: " costs $8.", brand: false, underline: "conflicting", marker: null },
    ]);
  });

  it("underlines overlapping claims once, Conflicting over Inconclusive", () => {
    const segments = answerSegments("abcdefghij", {
      brand: [],
      underlines: [
        { start: 0, end: 6, kind: "inconclusive" },
        { start: 4, end: 10, kind: "conflicting" },
      ],
    });
    expect(segments.map((s) => [s.text, s.underline])).toEqual([
      ["abcd", "inconclusive"],
      ["efghij", "conflicting"],
    ]);
  });

  it("drops spans outside the text instead of shifting the underline", () => {
    const segments = answerSegments("short", { brand: [], underlines: [{ start: 2, end: 40, kind: "conflicting" }] });
    expect(segments).toEqual([{ text: "short", brand: false, underline: null, marker: null }]);
  });

  it("leaves [n] as text unless the answer uses citation markers", () => {
    expect(answerSegments("Fast [1].", { brand: [], underlines: [] })).toEqual([{ text: "Fast [1].", brand: false, underline: null, marker: null }]);
  });

  it("splits out [n] citation markers with their number", () => {
    const segments = answerSegments("Fast [1][2].", { brand: [], underlines: [], markers: true });
    expect(segments.map((s) => [s.text, s.marker])).toEqual([
      ["Fast ", null],
      ["[1]", 1],
      ["[2]", 2],
      [".", null],
    ]);
  });

  it("returns one plain segment when nothing is marked", () => {
    expect(answerSegments("plain", { brand: [], underlines: [] })).toEqual([{ text: "plain", brand: false, underline: null, marker: null }]);
  });

  it("returns nothing for empty text", () => {
    expect(answerSegments("", { brand: [], underlines: [] })).toEqual([]);
  });
});
