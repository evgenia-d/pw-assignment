/** GET /api/projects/:id/overview: the latest succeeded run's visibility (accuracy is added in Slice 9). */
import { z } from "zod";
import { ENTITY_KINDS } from "@/domain/aliases";
import { PROVIDERS } from "@/domain/runs";
import { type Share, VISIBILITY_MODES, type VisibilityRow, type VisibilitySet } from "@/domain/visibility";

const count = z.number().int().nonnegative();

const shareSchema = z.object({ mentioned: count, total: count }) satisfies z.ZodType<Share>;

const visibilityRowSchema = z.object({
  entityId: z.string(),
  allModels: shareSchema,
  byProvider: z.array(z.object({ provider: z.enum(PROVIDERS), share: shareSchema })),
}) satisfies z.ZodType<VisibilityRow>;

const visibilitySetSchema = z.object({
  rows: z.array(visibilityRowSchema),
  brandMissing: count,
}) satisfies z.ZodType<VisibilitySet>;

export const overviewResponseSchema = z.object({
  /** The run shown: the latest succeeded one; null before the first. */
  run: z.object({ id: z.string(), createdAt: z.string(), finishedAt: z.string().nullable() }).nullable(),
  visibility: z
    .object({
      brandId: z.string(),
      entities: z.array(z.object({ id: z.string(), name: z.string(), kind: z.enum(ENTITY_KINDS) })),
      /** Models that answered in the run, in provider order: the table's columns. */
      providers: z.array(z.object({ provider: z.enum(PROVIDERS), modelId: z.string() })),
      /** Prompts in the run whose text names the brand (the note on why the default view flatters it). */
      promptsNamingBrand: z.object({ named: count, total: count }),
      /** Both toggle positions, so switching is instant and needs no request. */
      sets: z.record(z.enum(VISIBILITY_MODES), visibilitySetSchema),
    })
    .nullable(),
});
export type OverviewResponse = z.infer<typeof overviewResponseSchema>;
