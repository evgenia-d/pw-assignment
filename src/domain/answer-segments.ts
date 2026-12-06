/**
 * The answer overlay's text (SPEC "Prompts"): plainText split into runs so the brand is highlighted and
 * problem claims are underlined by their stored offsets, with Perplexity `[n]` markers set apart. The
 * result is rendered as text nodes, never HTML.
 */
import type { Span } from "./mentions";

export const UNDERLINE_KINDS = ["conflicting", "inconclusive"] as const;
export type UnderlineKind = (typeof UNDERLINE_KINDS)[number];

export interface Segment {
  text: string;
  brand: boolean;
  underline: UnderlineKind | null;
  /** The n of a `[n]` citation marker. */
  marker: number | null;
}

const MARKER = /\[(\d{1,3})\]/g;

const inText = (length: number) => (s: Span) => s.start >= 0 && s.end <= length && s.start < s.end;

/**
 * Segments covering `text` in order (their texts join back to it). Spans outside the text are dropped,
 * never clamped. Where claims overlap, Conflicting wins over Inconclusive. `markers`: split out `[n]`.
 */
export function answerSegments(text: string, marks: { brand: readonly Span[]; underlines: readonly (Span & { kind: UnderlineKind })[]; markers?: boolean }): Segment[] {
  const valid = inText(text.length);
  const brand = marks.brand.filter(valid);
  const underlines = marks.underlines.filter(valid);
  // Only answers that use citation markers (Perplexity): a literal "[2]" elsewhere stays text.
  const markers = (marks.markers === true ? [...text.matchAll(MARKER)] : []).map((m) => ({ start: m.index, end: m.index + m[0].length, n: Number(m[1]) }));

  const cuts = new Set([0, text.length]);
  for (const s of [...brand, ...underlines, ...markers]) {
    cuts.add(s.start);
    cuts.add(s.end);
  }
  const points = [...cuts].sort((a, b) => a - b);

  const segments: Segment[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const start = points[i] ?? 0;
    const end = points[i + 1] ?? 0;
    const covers = (s: Span) => s.start <= start && end <= s.end;
    const kinds = underlines.filter(covers).map((u) => u.kind);
    const segment: Segment = {
      text: text.slice(start, end),
      brand: brand.some(covers),
      underline: kinds.includes("conflicting") ? "conflicting" : (kinds[0] ?? null),
      marker: markers.find(covers)?.n ?? null,
    };
    const last = segments.at(-1);
    // Adjacent runs that look the same are one segment (markers stay separate: each is its own link).
    if (last && segment.marker === null && last.marker === null && last.brand === segment.brand && last.underline === segment.underline) last.text += segment.text;
    else segments.push(segment);
  }
  return segments;
}
