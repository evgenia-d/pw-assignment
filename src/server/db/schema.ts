/**
 * The only table definition. Migrations in `drizzle/` are generated from this file by drizzle-kit.
 *
 * Conventions:
 * - ids are UUID strings made in code, so a recorded run can be imported with its ids.
 * - timestamps are ISO-8601 UTC strings made by the server (never SQL defaults).
 * - money is integer micro-dollars ($1 = 1,000,000).
 * - enum columns carry a CHECK constraint so bad values fail in the database, not later in the UI.
 */
import { randomUUID } from "node:crypto";
import { type SQL, sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { ALIAS_KINDS, ENTITY_KINDS } from "@/domain/aliases";
import { ANSWER_ERROR_TYPES } from "@/domain/answer-errors";
import { CHECK_STATUSES, CLAIM_CATEGORIES, POLARITIES } from "@/domain/claims";
import { USAGE_STEPS } from "@/domain/cost";
import { FAILURE_KINDS } from "@/domain/retry";
import { EVIDENCE_TIERS, SNAPSHOT_STATUSES, UNAVAILABLE_REASONS } from "@/domain/evidence-vocab";
import {
  ACTIVE_RUN_STATUSES,
  ANSWER_STATUSES,
  PROVIDERS,
  RUN_STAGES,
  RUN_STATUSES,
  RUN_TRIGGERS,
} from "@/domain/runs";
import { SOURCE_TYPES } from "@/domain/url";
import { OUTCOMES, QUOTE_LABELS, VERDICTS } from "@/domain/verdicts";

const id = () => text("id").primaryKey().$defaultFn(() => randomUUID());

/** `CHECK (column IN ('a', 'b'))` for an enum column. */
function oneOf(column: SQL, values: readonly string[]): SQL {
  return sql`${column} in (${sql.join(
    values.map((v) => sql.raw(`'${v.replaceAll("'", "''")}'`)),
    sql`, `,
  )})`;
}

// ─── Project configuration ────────────────────────────────────────────────

export const projects = sqliteTable("projects", {
  id: id(),
  /** The brand's name, kept equal to its brand entity's name in the same transaction (create, settings). */
  name: text("name").notNull(),
  /** https origin, e.g. "https://linear.app". */
  websiteUrl: text("website_url").notNull(),
  /** Host without "www.", e.g. "linear.app". */
  domain: text("domain").notNull(),
  createdAt: text("created_at").notNull(),
  /** Last change to prompts, brand, aliases, competitors or evidence URLs: drives the stale banner. */
  configChangedAt: text("config_changed_at").notNull(),
});

/** The brand and its competitors. */
export const entities = sqliteTable(
  "entities",
  {
    id: id(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ENTITY_KINDS }).notNull(),
    name: text("name").notNull(),
    /** Optional for competitors (see seed notes); the brand's is the project domain. */
    domain: text("domain"),
    position: integer("position").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("entities_project_name_uq").on(t.projectId, t.name),
    uniqueIndex("entities_one_brand_per_project_uq").on(t.projectId).where(sql`kind = 'brand'`),
    check("entities_kind_ck", oneOf(sql`kind`, ENTITY_KINDS)),
  ],
);

/** Strings that count as a mention. name/custom match case-sensitively; domain case-insensitively. */
export const entityAliases = sqliteTable(
  "entity_aliases",
  {
    id: id(),
    entityId: text("entity_id")
      .notNull()
      .references(() => entities.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    kind: text("kind", { enum: ALIAS_KINDS }).notNull(),
  },
  (t) => [
    uniqueIndex("entity_aliases_entity_text_uq").on(t.entityId, t.text),
    check("entity_aliases_kind_ck", oneOf(sql`kind`, ALIAS_KINDS)),
  ],
);

/** Own-site pages sent to the judge for every claim. */
export const evidenceUrls = sqliteTable(
  "evidence_urls",
  {
    id: id(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    position: integer("position").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [uniqueIndex("evidence_urls_project_url_uq").on(t.projectId, t.url)],
);

export const prompts = sqliteTable(
  "prompts",
  {
    id: id(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    position: integer("position").notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [uniqueIndex("prompts_project_text_uq").on(t.projectId, t.text)],
);

// ─── Runs and answers ─────────────────────────────────────────────────────

export const runs = sqliteTable(
  "runs",
  {
    id: id(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    trigger: text("trigger", { enum: RUN_TRIGGERS }).notNull(),
    status: text("status", { enum: RUN_STATUSES }).notNull(),
    stage: text("stage", { enum: RUN_STAGES }),
    /** JSON snapshot of the model ids and tier used, so a run proves which tier produced it. */
    modelConfig: text("model_config").notNull(),
    /** Set on the imported recorded run: the date it was recorded (header tag "Recorded run · date"). */
    recordedAt: text("recorded_at"),
    /** Grouping failed twice: every claim is its own group and the Claims tab shows a banner. */
    groupingFailed: integer("grouping_failed", { mode: "boolean" }).notNull().default(false),
    /** Extracted claims dropped because their span wasn't in the answer (Claims tab footer). */
    claimsRejected: integer("claims_rejected").notNull().default(0),
    errorMessage: text("error_message"),
    createdAt: text("created_at").notNull(),
    startedAt: text("started_at"),
    finishedAt: text("finished_at"),
  },
  (t) => [
    // One active run per project, enforced by the database: a second insert fails → 409.
    uniqueIndex("runs_one_active_per_project_uq")
      .on(t.projectId)
      .where(oneOf(sql`status`, ACTIVE_RUN_STATUSES)),
    // "Latest (finished) run per project" is one indexed lookup.
    index("runs_project_status_created_idx").on(t.projectId, t.status, t.createdAt),
    index("runs_project_created_idx").on(t.projectId, t.createdAt),
    check("runs_trigger_ck", oneOf(sql`trigger`, RUN_TRIGGERS)),
    check("runs_status_ck", oneOf(sql`status`, RUN_STATUSES)),
    check("runs_stage_ck", sql`stage is null or ${oneOf(sql`stage`, RUN_STAGES)}`),
  ],
);

/** One prompt × model in one run. Usage columns are totals over all attempts; per-call rows are in `usage`. */
export const answers = sqliteTable(
  "answers",
  {
    id: id(),
    runId: text("run_id")
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    promptId: text("prompt_id")
      .notNull()
      .references(() => prompts.id, { onDelete: "cascade" }),
    /** The prompt as asked; prompts are edited in place. */
    promptText: text("prompt_text").notNull(),
    provider: text("provider", { enum: PROVIDERS }).notNull(),
    modelId: text("model_id").notNull(),
    status: text("status", { enum: ANSWER_STATUSES }).notNull(),
    /** Text as returned by the provider (markdown). */
    text: text("text"),
    /** Deterministic markdown-stripped text: the one text used for extraction, spans, mentions and display. */
    plainText: text("plain_text"),
    /** Why it failed, or a warning on a succeeded answer (one list in `src/domain/answer-errors.ts`). */
    errorType: text("error_type", { enum: ANSWER_ERROR_TYPES }),
    /** The fixed message for errorType, never provider text (that goes to the log). */
    errorMessage: text("error_message"),
    /** Claim extraction failed for this answer (a failure kind, e.g. "invalid_response"); null = extracted or skipped. */
    extractError: text("extract_error"),
    retries: integer("retries").notNull().default(0),
    latencyMs: integer("latency_ms"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    searches: integer("searches"),
    costMicros: integer("cost_micros"),
    /** Provider response body as JSON, keys stripped. */
    rawResponse: text("raw_response"),
    /** Set on answers copied into a Re-check run. */
    copiedFromAnswerId: text("copied_from_answer_id").references((): ReturnType<typeof text> => answers.id, {
      onDelete: "set null",
    }),
    createdAt: text("created_at").notNull(),
    startedAt: text("started_at"),
    finishedAt: text("finished_at"),
  },
  (t) => [
    // One answer per prompt × model in a run: a re-run stage or a double copy can't double-count a cell.
    uniqueIndex("answers_run_prompt_provider_uq").on(t.runId, t.promptId, t.provider),
    index("answers_prompt_idx").on(t.promptId),
    index("answers_copied_from_idx").on(t.copiedFromAnswerId),
    check("answers_provider_ck", oneOf(sql`provider`, PROVIDERS)),
    check("answers_status_ck", oneOf(sql`status`, ANSWER_STATUSES)),
    check("answers_error_type_ck", sql`error_type is null or ${oneOf(sql`error_type`, ANSWER_ERROR_TYPES)}`),
  ],
);

/** URLs an answer cited, deduped per answer by normalized URL. */
export const citations = sqliteTable(
  "citations",
  {
    id: id(),
    answerId: text("answer_id")
      .notNull()
      .references(() => answers.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    normalizedUrl: text("normalized_url").notNull(),
    title: text("title"),
    snippet: text("snippet"),
    sourceType: text("source_type", { enum: SOURCE_TYPES }).notNull(),
    position: integer("position").notNull(),
  },
  (t) => [
    uniqueIndex("citations_answer_url_uq").on(t.answerId, t.normalizedUrl),
    check("citations_source_type_ck", oneOf(sql`source_type`, SOURCE_TYPES)),
  ],
);

/** Mention count per answer × entity (0 = not mentioned). Highlights are computed at render. */
export const mentions = sqliteTable(
  "mentions",
  {
    id: id(),
    answerId: text("answer_id")
      .notNull()
      .references(() => answers.id, { onDelete: "cascade" }),
    entityId: text("entity_id")
      .notNull()
      .references(() => entities.id, { onDelete: "cascade" }),
    count: integer("count").notNull(),
  },
  (t) => [
    uniqueIndex("mentions_answer_entity_uq").on(t.answerId, t.entityId),
    index("mentions_entity_idx").on(t.entityId),
    check("mentions_count_ck", sql`count >= 0`),
  ],
);

// ─── Claims ───────────────────────────────────────────────────────────────

/** Claims from one run that state the same fact. Outcome fields are computed in code from verdicts. */
export const claimGroups = sqliteTable(
  "claim_groups",
  {
    id: id(),
    runId: text("run_id")
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    canonicalText: text("canonical_text").notNull(),
    category: text("category", { enum: CLAIM_CATEGORIES }).notNull(),
    checkStatus: text("check_status", { enum: CHECK_STATUSES }).notNull().default("pending"),
    /**
     * What stage 7 decided at run time: an audit snapshot. Screens re-derive the outcome and these flags from
     * re-verified quotes (`checkGroups`); `outcome` is compared with that to log `claims.outcome_mismatch`.
     */
    outcome: text("outcome", { enum: OUTCOMES }),
    thirdPartyOnly: integer("third_party_only", { mode: "boolean" }).notNull().default(false),
    thirdPartyDisagrees: integer("third_party_disagrees", { mode: "boolean" }).notNull().default(false),
    needsUpdate: integer("needs_update", { mode: "boolean" }).notNull().default(false),
    /** Judge quotes dropped because they weren't on the page (after one retry). */
    quotesDropped: integer("quotes_dropped").notNull().default(0),
    checkError: text("check_error"),
    position: integer("position").notNull(),
  },
  (t) => [
    index("claim_groups_run_idx").on(t.runId),
    check("claim_groups_category_ck", oneOf(sql`category`, CLAIM_CATEGORIES)),
    check("claim_groups_check_status_ck", oneOf(sql`check_status`, CHECK_STATUSES)),
    check("claim_groups_outcome_ck", sql`outcome is null or ${oneOf(sql`outcome`, OUTCOMES)}`),
  ],
);

/** One atomic fact from one answer, with its source span verified in the answer's plainText. */
export const claims = sqliteTable(
  "claims",
  {
    id: id(),
    answerId: text("answer_id")
      .notNull()
      .references(() => answers.id, { onDelete: "cascade" }),
    /** Null until the grouping stage has run. */
    groupId: text("group_id").references(() => claimGroups.id, { onDelete: "set null" }),
    text: text("text").notNull(),
    category: text("category", { enum: CLAIM_CATEGORIES }).notNull(),
    subject: text("subject").notNull(),
    attribute: text("attribute").notNull(),
    value: text("value").notNull(),
    polarity: text("polarity", { enum: POLARITIES }).notNull(),
    /** JSON array of strings, e.g. ["around", "billed yearly"]. */
    qualifiers: text("qualifiers").notNull().default("[]"),
    spanStart: integer("span_start").notNull(),
    spanEnd: integer("span_end").notNull(),
    position: integer("position").notNull(),
  },
  (t) => [
    index("claims_answer_idx").on(t.answerId),
    index("claims_group_idx").on(t.groupId),
    check("claims_category_ck", oneOf(sql`category`, CLAIM_CATEGORIES)),
    check("claims_polarity_ck", oneOf(sql`polarity`, POLARITIES)),
    check("claims_span_ck", sql`span_start >= 0 and span_end > span_start`),
  ],
);

// ─── Evidence ─────────────────────────────────────────────────────────────

/** A page fetched once per run (deduped by normalized URL) and its normalized text. */
export const snapshots = sqliteTable(
  "snapshots",
  {
    id: id(),
    runId: text("run_id")
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    normalizedUrl: text("normalized_url").notNull(),
    finalUrl: text("final_url"),
    sourceType: text("source_type", { enum: SOURCE_TYPES }).notNull(),
    status: text("status", { enum: SNAPSHOT_STATUSES }).notNull(),
    /** Why the page couldn't be used: a code from UNAVAILABLE_REASONS (labels in UNAVAILABLE_REASON_LABELS). */
    unavailableReason: text("unavailable_reason", { enum: UNAVAILABLE_REASONS }),
    httpStatus: integer("http_status"),
    contentType: text("content_type"),
    /** Normalized page text; quotes are verified as exact substrings of it. */
    text: text("text"),
    truncated: integer("truncated", { mode: "boolean" }).notNull().default(false),
    fetchedAt: text("fetched_at").notNull(),
  },
  (t) => [
    uniqueIndex("snapshots_run_url_uq").on(t.runId, t.normalizedUrl),
    check("snapshots_source_type_ck", oneOf(sql`source_type`, SOURCE_TYPES)),
    check("snapshots_status_ck", oneOf(sql`status`, SNAPSHOT_STATUSES)),
    check("snapshots_unavailable_reason_ck", sql`unavailable_reason is null or ${oneOf(sql`unavailable_reason`, UNAVAILABLE_REASONS)}`),
  ],
);

/** One page checked for one claim group, with its verdict derived in code from verified quotes. */
export const groupSources = sqliteTable(
  "group_sources",
  {
    id: id(),
    groupId: text("group_id")
      .notNull()
      .references(() => claimGroups.id, { onDelete: "cascade" }),
    snapshotId: text("snapshot_id")
      .notNull()
      .references(() => snapshots.id, { onDelete: "cascade" }),
    tier: text("tier", { enum: EVIDENCE_TIERS }).notNull(),
    /** Null when the snapshot is unavailable (not a verdict). */
    verdict: text("verdict", { enum: VERDICTS }),
    rationale: text("rationale"),
    /** Kept only if it is an exact substring of one of this source's verified quotes. */
    sourceValue: text("source_value"),
    /** Citations of the group's answers that point at this page. */
    citedByCount: integer("cited_by_count").notNull().default(0),
    position: integer("position").notNull(),
  },
  (t) => [
    uniqueIndex("group_sources_group_snapshot_uq").on(t.groupId, t.snapshotId),
    index("group_sources_snapshot_idx").on(t.snapshotId),
    check("group_sources_tier_ck", oneOf(sql`tier`, EVIDENCE_TIERS)),
    check("group_sources_verdict_ck", sql`verdict is null or ${oneOf(sql`verdict`, VERDICTS)}`),
  ],
);

/** A verified verbatim quote: text == snapshot.text.slice(start, end). */
export const quotes = sqliteTable(
  "quotes",
  {
    id: id(),
    groupSourceId: text("group_source_id")
      .notNull()
      .references(() => groupSources.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    label: text("label", { enum: QUOTE_LABELS }).notNull(),
    start: integer("start").notNull(),
    end: integer("end").notNull(),
    position: integer("position").notNull(),
  },
  (t) => [
    index("quotes_group_source_idx").on(t.groupSourceId),
    check("quotes_label_ck", oneOf(sql`label`, QUOTE_LABELS)),
    // Non-empty only: the 20–400 rule lives in src/domain, because SQLite's length() counts code points
    // and JS counts UTF-16 units, so a valid 20-char quote with an emoji would fail a 20 minimum here.
    check("quotes_text_ck", sql`length(text) > 0`),
    check("quotes_span_ck", sql`start >= 0 and "end" > start`),
  ],
);

// ─── Usage ────────────────────────────────────────────────────────────────

/** One row per LLM call attempt that reached the provider, including failed ones. */
export const usage = sqliteTable(
  "usage",
  {
    id: id(),
    runId: text("run_id")
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    answerId: text("answer_id").references(() => answers.id, { onDelete: "set null" }),
    groupId: text("group_id").references(() => claimGroups.id, { onDelete: "set null" }),
    step: text("step", { enum: USAGE_STEPS }).notNull(),
    provider: text("provider", { enum: PROVIDERS }).notNull(),
    modelId: text("model_id").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
    cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
    /** Null = the provider doesn't report it (Perplexity). */
    searches: integer("searches"),
    /** Null = price unknown (e.g. a model missing from the price table); totals then show "unknown", never $0. */
    costMicros: integer("cost_micros"),
    ok: integer("ok", { mode: "boolean" }).notNull(),
    errorType: text("error_type", { enum: FAILURE_KINDS }),
    latencyMs: integer("latency_ms").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    index("usage_run_idx").on(t.runId),
    index("usage_answer_idx").on(t.answerId),
    index("usage_group_idx").on(t.groupId),
    check("usage_step_ck", oneOf(sql`step`, USAGE_STEPS)),
    check("usage_provider_ck", oneOf(sql`provider`, PROVIDERS)),
    check("usage_cost_ck", sql`cost_micros is null or cost_micros >= 0`),
    check("usage_error_type_ck", sql`error_type is null or ${oneOf(sql`error_type`, FAILURE_KINDS)}`),
  ],
);
