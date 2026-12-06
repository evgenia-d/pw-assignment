/**
 * The extractor's output (claims about the brand in one answer). Parsed, never cast; the cap, span check
 * and dedupe happen in code (`verifyClaims`), so the schema carries no array limits: an answer with 16
 * claims shouldn't cost a retry.
 */
import { z } from "zod";
import { CLAIM_CATEGORIES, type ExtractedClaim, POLARITIES } from "@/domain/claims";

const nonBlank = z.string().trim().min(1);

export const extractedClaimSchema = z.object({
  text: nonBlank.describe("The claim as one self-contained sentence that names the brand, keeping the answer's exact numbers and wording; never corrected."),
  category: z.enum(CLAIM_CATEGORIES),
  subject: nonBlank.describe('What the claim is about, e.g. "Linear Basic plan".'),
  attribute: nonBlank.describe('The property stated, e.g. "price per user per month".'),
  value: nonBlank.describe('The stated value without hedges, e.g. "$10", "SOC 2 Type II", "available".'),
  polarity: z.enum(POLARITIES).describe('"denies" when the answer says the brand does NOT have/do the value.'),
  qualifiers: z.array(z.string()).describe('Hedges and conditions, e.g. ["around", "billed yearly"].'),
  span: nonBlank.describe("The answer sentence (or line) stating the claim, copied character for character."),
}) satisfies z.ZodType<ExtractedClaim>;

export const extractionOutputSchema = z.object({ claims: z.array(extractedClaimSchema) });
export type ExtractionOutput = z.infer<typeof extractionOutputSchema>;
