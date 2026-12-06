/** The grouping model's output: groups of claim ids with canonical text. The guard (`guardGroups`) fixes the rest. */
import { z } from "zod";
import { POLARITIES } from "@/domain/claims";
import type { ProposedGroup } from "@/domain/grouping-guard";

/** One claim as the grouping model sees it: a short id ("c1") and the extracted fields. */
export const groupingInputClaimSchema = z.object({
  id: z.string(),
  text: z.string(),
  subject: z.string(),
  attribute: z.string(),
  value: z.string(),
  polarity: z.enum(POLARITIES),
  qualifiers: z.array(z.string()),
});
export type GroupingInputClaim = z.infer<typeof groupingInputClaimSchema>;

export const proposedGroupSchema = z.object({
  canonicalText: z.string().trim().min(1).describe("One sentence stating the shared fact, naming the brand."),
  claimIds: z.array(z.string()).min(1),
}) satisfies z.ZodType<ProposedGroup>;

export const groupingOutputSchema = z.object({ groups: z.array(proposedGroupSchema) });
export type GroupingOutput = z.infer<typeof groupingOutputSchema>;
