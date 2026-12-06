/**
 * The judge's output: per page, labeled quotes, an optional source value and a one-line rationale. The
 * model returns no verdict: code derives it from the quotes that verify (`judgeSource`). Limits (20–400
 * chars, ≤3 quotes per page) are enforced in code, so one long quote can't fail the whole output.
 */
import { z } from "zod";
import type { CandidateQuote, JudgeEntry } from "@/domain/quotes";
import { QUOTE_LABELS } from "@/domain/verdicts";

export const judgeQuoteSchema = z.object({
  text: z.string().describe("Copied character for character from the page: one contiguous passage, 20-400 characters."),
  label: z.enum(QUOTE_LABELS),
}) satisfies z.ZodType<CandidateQuote>;

export const judgeSourceSchema = z.object({
  sourceId: z.string().describe("The id attribute of the <page> block."),
  quotes: z.array(judgeQuoteSchema),
  sourceValue: z.string().nullable().describe("The page's value for what the claim is about, copied from inside one of the quotes; null if none."),
  rationale: z.string().describe("One short sentence."),
}) satisfies z.ZodType<JudgeEntry>;
export type JudgeSource = z.infer<typeof judgeSourceSchema>;

export const judgeOutputSchema = z.object({ sources: z.array(judgeSourceSchema) });
export type JudgeOutput = z.infer<typeof judgeOutputSchema>;
