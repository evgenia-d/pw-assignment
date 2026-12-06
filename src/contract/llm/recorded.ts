/** A recorded fact-check model call (written by scripts/record-claims.ts, never by hand). */
import { z } from "zod";
import { tokenUsageSchema } from "@/contract/answer";

export const recordedCheckSchema = z.object({
  recorded: z.object({
    modelId: z.string().min(1),
    effort: z.enum(["low", "medium", "high"]),
    recordedAt: z.iso.datetime(),
    script: z.string().min(1),
    /** The fixture(s) the call's input came from. */
    source: z.string().min(1),
  }),
  /** Grouping only: the claims sent (short ids), so a test can replay the guard on the recorded output. */
  input: z.unknown().optional(),
  /** What the model returned, unvalidated: the fixture test checks it against the output schema. */
  output: z.unknown(),
  usage: tokenUsageSchema,
});
export type RecordedCheck = z.infer<typeof recordedCheckSchema>;
