CREATE TABLE `answers` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`prompt_id` text NOT NULL,
	`prompt_text` text NOT NULL,
	`provider` text NOT NULL,
	`model_id` text NOT NULL,
	`status` text NOT NULL,
	`text` text,
	`plain_text` text,
	`error_type` text,
	`error_message` text,
	`retries` integer DEFAULT 0 NOT NULL,
	`latency_ms` integer,
	`input_tokens` integer,
	`output_tokens` integer,
	`searches` integer,
	`cost_micros` integer,
	`raw_response` text,
	`copied_from_answer_id` text,
	`created_at` text NOT NULL,
	`started_at` text,
	`finished_at` text,
	FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`prompt_id`) REFERENCES `prompts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`copied_from_answer_id`) REFERENCES `answers`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "answers_provider_ck" CHECK(provider in ('anthropic', 'openai', 'perplexity')),
	CONSTRAINT "answers_status_ck" CHECK(status in ('queued', 'running', 'succeeded', 'failed', 'interrupted'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `answers_run_prompt_provider_uq` ON `answers` (`run_id`,`prompt_id`,`provider`);--> statement-breakpoint
CREATE INDEX `answers_prompt_idx` ON `answers` (`prompt_id`);--> statement-breakpoint
CREATE INDEX `answers_copied_from_idx` ON `answers` (`copied_from_answer_id`);--> statement-breakpoint
CREATE TABLE `citations` (
	`id` text PRIMARY KEY NOT NULL,
	`answer_id` text NOT NULL,
	`url` text NOT NULL,
	`normalized_url` text NOT NULL,
	`title` text,
	`snippet` text,
	`source_type` text NOT NULL,
	`position` integer NOT NULL,
	FOREIGN KEY (`answer_id`) REFERENCES `answers`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "citations_source_type_ck" CHECK(source_type in ('own', 'competitor', 'third_party'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `citations_answer_url_uq` ON `citations` (`answer_id`,`normalized_url`);--> statement-breakpoint
CREATE TABLE `claim_groups` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`canonical_text` text NOT NULL,
	`category` text NOT NULL,
	`check_status` text DEFAULT 'pending' NOT NULL,
	`outcome` text,
	`third_party_only` integer DEFAULT false NOT NULL,
	`third_party_disagrees` integer DEFAULT false NOT NULL,
	`needs_update` integer DEFAULT false NOT NULL,
	`quotes_dropped` integer DEFAULT 0 NOT NULL,
	`check_error` text,
	`position` integer NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "claim_groups_category_ck" CHECK(category in ('pricing', 'plans_limits', 'features', 'integrations', 'security_compliance', 'company_facts', 'other')),
	CONSTRAINT "claim_groups_check_status_ck" CHECK(check_status in ('pending', 'checked', 'failed')),
	CONSTRAINT "claim_groups_outcome_ck" CHECK(outcome is null or outcome in ('confirmed', 'conflicting', 'inconclusive'))
);
--> statement-breakpoint
CREATE INDEX `claim_groups_run_idx` ON `claim_groups` (`run_id`);--> statement-breakpoint
CREATE TABLE `claims` (
	`id` text PRIMARY KEY NOT NULL,
	`answer_id` text NOT NULL,
	`group_id` text,
	`text` text NOT NULL,
	`category` text NOT NULL,
	`subject` text NOT NULL,
	`attribute` text NOT NULL,
	`value` text NOT NULL,
	`polarity` text NOT NULL,
	`qualifiers` text DEFAULT '[]' NOT NULL,
	`span_start` integer NOT NULL,
	`span_end` integer NOT NULL,
	`position` integer NOT NULL,
	FOREIGN KEY (`answer_id`) REFERENCES `answers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`group_id`) REFERENCES `claim_groups`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "claims_category_ck" CHECK(category in ('pricing', 'plans_limits', 'features', 'integrations', 'security_compliance', 'company_facts', 'other')),
	CONSTRAINT "claims_polarity_ck" CHECK(polarity in ('affirms', 'denies')),
	CONSTRAINT "claims_span_ck" CHECK(span_start >= 0 and span_end > span_start)
);
--> statement-breakpoint
CREATE INDEX `claims_answer_idx` ON `claims` (`answer_id`);--> statement-breakpoint
CREATE INDEX `claims_group_idx` ON `claims` (`group_id`);--> statement-breakpoint
CREATE TABLE `entities` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`domain` text,
	`position` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "entities_kind_ck" CHECK(kind in ('brand', 'competitor'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `entities_project_name_uq` ON `entities` (`project_id`,`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `entities_one_brand_per_project_uq` ON `entities` (`project_id`) WHERE kind = 'brand';--> statement-breakpoint
CREATE TABLE `entity_aliases` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_id` text NOT NULL,
	`text` text NOT NULL,
	`kind` text NOT NULL,
	FOREIGN KEY (`entity_id`) REFERENCES `entities`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "entity_aliases_kind_ck" CHECK(kind in ('name', 'domain', 'custom'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `entity_aliases_entity_text_uq` ON `entity_aliases` (`entity_id`,`text`);--> statement-breakpoint
CREATE TABLE `evidence_urls` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`url` text NOT NULL,
	`position` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `evidence_urls_project_url_uq` ON `evidence_urls` (`project_id`,`url`);--> statement-breakpoint
CREATE TABLE `group_sources` (
	`id` text PRIMARY KEY NOT NULL,
	`group_id` text NOT NULL,
	`snapshot_id` text NOT NULL,
	`tier` text NOT NULL,
	`verdict` text,
	`rationale` text,
	`source_value` text,
	`cited_by_count` integer DEFAULT 0 NOT NULL,
	`position` integer NOT NULL,
	FOREIGN KEY (`group_id`) REFERENCES `claim_groups`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`snapshot_id`) REFERENCES `snapshots`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "group_sources_tier_ck" CHECK(tier in ('own', 'third_party')),
	CONSTRAINT "group_sources_verdict_ck" CHECK(verdict is null or verdict in ('supports', 'contradicts', 'mixed', 'nothing_relevant'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `group_sources_group_snapshot_uq` ON `group_sources` (`group_id`,`snapshot_id`);--> statement-breakpoint
CREATE INDEX `group_sources_snapshot_idx` ON `group_sources` (`snapshot_id`);--> statement-breakpoint
CREATE TABLE `mentions` (
	`id` text PRIMARY KEY NOT NULL,
	`answer_id` text NOT NULL,
	`entity_id` text NOT NULL,
	`count` integer NOT NULL,
	FOREIGN KEY (`answer_id`) REFERENCES `answers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`entity_id`) REFERENCES `entities`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "mentions_count_ck" CHECK(count >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mentions_answer_entity_uq` ON `mentions` (`answer_id`,`entity_id`);--> statement-breakpoint
CREATE INDEX `mentions_entity_idx` ON `mentions` (`entity_id`);--> statement-breakpoint
CREATE TABLE `projects` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`website_url` text NOT NULL,
	`domain` text NOT NULL,
	`created_at` text NOT NULL,
	`config_changed_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `prompts` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`text` text NOT NULL,
	`position` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `prompts_project_text_uq` ON `prompts` (`project_id`,`text`);--> statement-breakpoint
CREATE TABLE `quotes` (
	`id` text PRIMARY KEY NOT NULL,
	`group_source_id` text NOT NULL,
	`text` text NOT NULL,
	`label` text NOT NULL,
	`start` integer NOT NULL,
	`end` integer NOT NULL,
	`position` integer NOT NULL,
	FOREIGN KEY (`group_source_id`) REFERENCES `group_sources`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "quotes_label_ck" CHECK(label in ('supports', 'contradicts', 'related')),
	CONSTRAINT "quotes_text_ck" CHECK(length(text) > 0),
	CONSTRAINT "quotes_span_ck" CHECK(start >= 0 and "end" > start)
);
--> statement-breakpoint
CREATE INDEX `quotes_group_source_idx` ON `quotes` (`group_source_id`);--> statement-breakpoint
CREATE TABLE `runs` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`trigger` text NOT NULL,
	`status` text NOT NULL,
	`stage` text,
	`model_config` text NOT NULL,
	`recorded_at` text,
	`grouping_failed` integer DEFAULT false NOT NULL,
	`error_message` text,
	`created_at` text NOT NULL,
	`started_at` text,
	`finished_at` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "runs_trigger_ck" CHECK(trigger in ('run', 'recheck', 'retry')),
	CONSTRAINT "runs_status_ck" CHECK(status in ('queued', 'running', 'succeeded', 'failed', 'interrupted')),
	CONSTRAINT "runs_stage_ck" CHECK(stage is null or stage in ('answers', 'mentions', 'extract', 'group', 'evidence', 'judge', 'outcomes'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `runs_one_active_per_project_uq` ON `runs` (`project_id`) WHERE status in ('queued', 'running');--> statement-breakpoint
CREATE INDEX `runs_project_status_created_idx` ON `runs` (`project_id`,`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `runs_project_created_idx` ON `runs` (`project_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`url` text NOT NULL,
	`normalized_url` text NOT NULL,
	`final_url` text,
	`source_type` text NOT NULL,
	`status` text NOT NULL,
	`unavailable_reason` text,
	`http_status` integer,
	`content_type` text,
	`text` text,
	`truncated` integer DEFAULT false NOT NULL,
	`fetched_at` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "snapshots_source_type_ck" CHECK(source_type in ('own', 'competitor', 'third_party')),
	CONSTRAINT "snapshots_status_ck" CHECK(status in ('ok', 'unavailable'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `snapshots_run_url_uq` ON `snapshots` (`run_id`,`normalized_url`);--> statement-breakpoint
CREATE TABLE `usage` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`answer_id` text,
	`group_id` text,
	`step` text NOT NULL,
	`provider` text NOT NULL,
	`model_id` text NOT NULL,
	`input_tokens` integer DEFAULT 0 NOT NULL,
	`output_tokens` integer DEFAULT 0 NOT NULL,
	`cache_read_tokens` integer DEFAULT 0 NOT NULL,
	`cache_write_tokens` integer DEFAULT 0 NOT NULL,
	`searches` integer DEFAULT 0 NOT NULL,
	`cost_micros` integer,
	`ok` integer NOT NULL,
	`error_type` text,
	`latency_ms` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`answer_id`) REFERENCES `answers`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`group_id`) REFERENCES `claim_groups`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "usage_step_ck" CHECK(step in ('answer', 'extract', 'group', 'judge')),
	CONSTRAINT "usage_provider_ck" CHECK(provider in ('anthropic', 'openai', 'perplexity')),
	CONSTRAINT "usage_cost_ck" CHECK(cost_micros is null or cost_micros >= 0)
);
--> statement-breakpoint
CREATE INDEX `usage_run_idx` ON `usage` (`run_id`);--> statement-breakpoint
CREATE INDEX `usage_answer_idx` ON `usage` (`answer_id`);--> statement-breakpoint
CREATE INDEX `usage_group_idx` ON `usage` (`group_id`);