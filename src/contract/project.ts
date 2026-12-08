/**
 * Project and settings shapes. Request schemas normalize as they parse (website → https origin + domain,
 * competitor domain → bare host, evidence URLs → normalized), so the server stores what the schema
 * returns and the settings form can run the same schema for inline errors.
 */
import { z } from "zod";
import { FAILED_RUN_STATUSES } from "@/domain/runs";
import { isOnDomain, normalizeDomain, normalizeUrl, normalizeWebsite } from "@/domain/url";

const MAX_COMPETITORS = 20;
const MAX_OTHER_NAMES = 10;
const MAX_EVIDENCE_URLS = 50;

const entityName = z.string().trim().min(1, "Enter a name.").max(100, "Use at most 100 characters.");
const otherNames = z.array(z.string().trim().min(1, "Enter a name or remove the row.").max(100)).max(MAX_OTHER_NAMES);

const website = z
  .string()
  .max(2000)
  .transform((input, ctx) => {
    const normalized = normalizeWebsite(input);
    if (!normalized) {
      ctx.addIssue({ code: "custom", message: "Enter a website like linear.app." });
      return z.NEVER;
    }
    return normalized;
  });

/** Empty or missing → null; anything else must be a domain. */
const competitorDomain = z
  .string()
  .max(2000)
  .nullish()
  .transform((input, ctx) => {
    if (input == null || input.trim() === "") return null;
    const domain = normalizeDomain(input);
    if (!domain) {
      ctx.addIssue({ code: "custom", message: "Enter a domain like jira.com, or leave it empty." });
      return z.NEVER;
    }
    return domain;
  });

const competitorInput = z.strictObject({
  /** Set for a competitor that already exists (keeps its id, so past runs' mention rows stay linked). */
  id: z.string().min(1).optional(),
  name: entityName,
  domain: competitorDomain,
  otherNames: otherNames.default([]),
});

/** Names are compared case-insensitively: "jira" next to "Jira" is a typo, not a second competitor. */
function checkUniqueNames(brandName: string, competitors: readonly { name: string }[], ctx: z.RefinementCtx): void {
  const seen = new Set([brandName.toLowerCase()]);
  competitors.forEach((c, i) => {
    const key = c.name.toLowerCase();
    if (seen.has(key)) ctx.addIssue({ code: "custom", path: ["competitors", i, "name"], message: "This name is already listed." });
    seen.add(key);
  });
}

// ─── Requests ─────────────────────────────────────────────────────────────

/** POST /api/projects (R1: brand name, website URL, optional competitors). */
export const createProjectRequestSchema = z
  .strictObject({
    name: entityName,
    websiteUrl: website,
    competitors: z.array(competitorInput.omit({ id: true })).max(MAX_COMPETITORS).default([]),
  })
  .superRefine((v, ctx) => {
    checkUniqueNames(v.name, v.competitors, ctx);
  });
export type CreateProjectRequest = z.input<typeof createProjectRequestSchema>;
export type CreateProjectInput = z.output<typeof createProjectRequestSchema>;

/** PUT /api/projects/:id: the whole settings form; lists replace what is stored. */
export const updateSettingsRequestSchema = z
  .strictObject({
    name: entityName,
    websiteUrl: website,
    otherNames,
    competitors: z.array(competitorInput).max(MAX_COMPETITORS),
    evidenceUrls: z.array(z.string().max(2000)).max(MAX_EVIDENCE_URLS),
  })
  .superRefine((v, ctx) => {
    checkUniqueNames(v.name, v.competitors, ctx);
    const ids = v.competitors.flatMap((c) => (c.id ? [c.id] : []));
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: "custom", path: ["competitors"], message: "A competitor is listed twice." });
    v.evidenceUrls.forEach((url, i) => {
      const normalized = normalizeUrl(url);
      if (!normalized) ctx.addIssue({ code: "custom", path: ["evidenceUrls", i], message: "Enter a full URL starting with https://." });
      // The fetcher only connects on 80/443 (URL drops a default port, so any port left is non-standard).
      else if (new URL(normalized).port !== "") {
        ctx.addIssue({ code: "custom", path: ["evidenceUrls", i], message: "Leave the port out: pages are only fetched on the standard ports." });
      } else if (!isOnDomain(normalized, v.websiteUrl.domain)) {
        ctx.addIssue({ code: "custom", path: ["evidenceUrls", i], message: `Pages to check must be on ${v.websiteUrl.domain}.` });
      }
    });
  })
  // Normalized and deduped: "/pricing" and "/pricing/" are one page.
  .transform((v) => ({ ...v, evidenceUrls: [...new Set(v.evidenceUrls.flatMap((u) => normalizeUrl(u) ?? []))] }));
export type UpdateSettingsRequest = z.input<typeof updateSettingsRequestSchema>;
export type UpdateSettingsInput = z.output<typeof updateSettingsRequestSchema>;

// ─── Responses ────────────────────────────────────────────────────────────

export const projectSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  websiteUrl: z.string(),
  domain: z.string(),
  /** When the latest succeeded run finished; null before the first one. */
  lastRunAt: z.string().nullable(),
});

/** GET /api/projects */
export const projectListResponseSchema = z.object({ projects: z.array(projectSummarySchema) });
export type ProjectListResponse = z.infer<typeof projectListResponseSchema>;

/** POST /api/projects → 201 */
export const createProjectResponseSchema = z.object({ id: z.string() });

/** GET /api/projects/:id, and PUT's response: what the settings form edits. */
export const settingsResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  websiteUrl: z.string(),
  domain: z.string(),
  otherNames: z.array(z.string()),
  competitors: z.array(z.object({ id: z.string(), name: z.string(), domain: z.string().nullable(), otherNames: z.array(z.string()) })),
  evidenceUrls: z.array(z.string()),
});
export type SettingsResponse = z.infer<typeof settingsResponseSchema>;

/** What the project layout renders in the header on every tab (server-rendered, not an API response). */
export const projectHeaderSchema = z.object({
  id: z.string(),
  name: z.string(),
  domain: z.string(),
  promptCount: z.number().int(),
  /** The run every tab shows: the latest succeeded one. */
  shownRun: z
    .object({
      id: z.string(),
      finishedAt: z.string().nullable(),
      /** Set on the imported recorded run ("Recorded run · date"). */
      recordedAt: z.string().nullable(),
      succeeded: z.number().int(),
      total: z.number().int(),
      /** Claims the Claims tab lists for this run (its tab count). */
      claimCount: z.number().int(),
    })
    .nullable(),
  /** The newest finished run when it failed or was interrupted after the shown one. */
  laterFailedRun: z
    .object({
      id: z.string(),
      finishedAt: z.string().nullable(),
      status: z.enum(FAILED_RUN_STATUSES),
      /** One of the runner's fixed messages ("No provider returned an answer"), never provider text. */
      errorMessage: z.string().nullable(),
    })
    .nullable(),
  activeRunId: z.string().nullable(),
  /** Prompts or settings changed after the shown run started (hidden while a run is active). */
  stale: z.boolean(),
});
export type ProjectHeader = z.infer<typeof projectHeaderSchema>;
