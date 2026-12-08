/** GET /api/projects/:id/overview: the latest succeeded run's visibility, accuracy, "Worth a look" and cost. */
import { z } from "zod";
import { ENTITY_KINDS } from "@/domain/aliases";
import type { StageCosts } from "@/domain/cost";
import type { Accuracy } from "@/domain/score";
import { PROVIDERS } from "@/domain/runs";
import { type Share, VISIBILITY_MODES, type VisibilityRow, type VisibilitySet } from "@/domain/visibility";
import type { WorthALook } from "@/domain/worth-a-look";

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

const accuracySchema = z.object({
  confirmed: count,
  confirmedThirdPartyOnly: count,
  conflicting: count,
  inconclusive: count,
  checked: count,
  score: z.number().min(0).max(1).nullable(),
}) satisfies z.ZodType<Accuracy>;

const worthALookSchema = z.object({
  conflicting: z.object({ facts: count, answers: count, prompts: count, allDecidedByOwnSite: z.boolean() }),
  inconclusive: z.object({ facts: count, answers: count }),
  needsUpdate: count,
  couldntCheck: count,
}) satisfies z.ZodType<WorthALook>;

/** Micro-dollars; null = unknown (a call had no known price), never shown as $0. */
const micros = z.number().int().nonnegative().nullable();

const costSchema = z.object({
  answer: micros,
  extract: micros,
  group: micros,
  judge: micros,
  total: micros,
  perGroupChecked: micros,
}) satisfies z.ZodType<StageCosts>;

export const overviewResponseSchema = z.object({
  brand: z.object({ name: z.string(), domain: z.string() }),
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
  /** Null before the first run. Outcomes are the ones Claims shows (worked out from re-verified quotes). */
  accuracy: z
    .object({
      overall: accuracySchema,
      /** One per answer model of the run, in provider order. */
      byProvider: z.array(z.object({ provider: z.enum(PROVIDERS), modelId: z.string(), accuracy: accuracySchema })),
      worthALook: worthALookSchema,
      cost: costSchema.extend({
        /** A Re-check run reuses stored answers: no answer cost of its own. */
        answersReused: z.boolean(),
        groupsChecked: count,
      }),
    })
    .nullable(),
});
export type OverviewResponse = z.infer<typeof overviewResponseSchema>;
