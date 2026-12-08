PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`trigger` text NOT NULL,
	`status` text NOT NULL,
	`stage` text,
	`model_config` text NOT NULL,
	`recorded_at` text,
	`grouping_failed` integer DEFAULT false NOT NULL,
	`claims_rejected` integer DEFAULT 0 NOT NULL,
	`error_message` text,
	`created_at` text NOT NULL,
	`started_at` text,
	`finished_at` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "runs_trigger_ck" CHECK(trigger in ('run', 'recheck')),
	CONSTRAINT "runs_status_ck" CHECK(status in ('queued', 'running', 'succeeded', 'failed', 'interrupted')),
	CONSTRAINT "runs_stage_ck" CHECK(stage is null or stage in ('answers', 'mentions', 'extract', 'group', 'evidence', 'judge', 'outcomes'))
);
--> statement-breakpoint
INSERT INTO `__new_runs`("id", "project_id", "trigger", "status", "stage", "model_config", "recorded_at", "grouping_failed", "claims_rejected", "error_message", "created_at", "started_at", "finished_at") SELECT "id", "project_id", "trigger", "status", "stage", "model_config", "recorded_at", "grouping_failed", "claims_rejected", "error_message", "created_at", "started_at", "finished_at" FROM `runs`;--> statement-breakpoint
DROP TABLE `runs`;--> statement-breakpoint
ALTER TABLE `__new_runs` RENAME TO `runs`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `runs_one_active_per_project_uq` ON `runs` (`project_id`) WHERE status in ('queued', 'running');--> statement-breakpoint
CREATE INDEX `runs_project_status_created_idx` ON `runs` (`project_id`,`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `runs_project_created_idx` ON `runs` (`project_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `__new_answers` (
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
	`extract_error` text,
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
	CONSTRAINT "answers_status_ck" CHECK(status in ('queued', 'running', 'succeeded', 'failed', 'interrupted')),
	CONSTRAINT "answers_error_type_ck" CHECK(error_type is null or error_type in ('rate_limit', 'quota', 'server', 'network', 'timeout', 'client', 'invalid_response', 'run_ended', 'store_failed', 'run_failed', 'interrupted', 'unreadable_body', 'truncated', 'web_search_error'))
);
--> statement-breakpoint
INSERT INTO `__new_answers`("id", "run_id", "prompt_id", "prompt_text", "provider", "model_id", "status", "text", "plain_text", "error_type", "error_message", "extract_error", "retries", "latency_ms", "input_tokens", "output_tokens", "searches", "cost_micros", "raw_response", "copied_from_answer_id", "created_at", "started_at", "finished_at") SELECT "id", "run_id", "prompt_id", "prompt_text", "provider", "model_id", "status", "text", "plain_text", "error_type", "error_message", "extract_error", "retries", "latency_ms", "input_tokens", "output_tokens", "searches", "cost_micros", "raw_response", "copied_from_answer_id", "created_at", "started_at", "finished_at" FROM `answers`;--> statement-breakpoint
DROP TABLE `answers`;--> statement-breakpoint
ALTER TABLE `__new_answers` RENAME TO `answers`;--> statement-breakpoint
CREATE UNIQUE INDEX `answers_run_prompt_provider_uq` ON `answers` (`run_id`,`prompt_id`,`provider`);--> statement-breakpoint
CREATE INDEX `answers_prompt_idx` ON `answers` (`prompt_id`);--> statement-breakpoint
CREATE INDEX `answers_copied_from_idx` ON `answers` (`copied_from_answer_id`);--> statement-breakpoint
CREATE TABLE `__new_snapshots` (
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
	CONSTRAINT "snapshots_status_ck" CHECK(status in ('ok', 'unavailable')),
	CONSTRAINT "snapshots_unavailable_reason_ck" CHECK(unavailable_reason is null or unavailable_reason in ('invalid_url', 'unsupported_scheme', 'unsupported_port', 'private_address', 'robots', 'too_many_redirects', 'http_error', 'unsupported_type', 'too_large', 'timeout', 'unreachable', 'near_empty', 'unreadable'))
);
--> statement-breakpoint
INSERT INTO `__new_snapshots`("id", "run_id", "url", "normalized_url", "final_url", "source_type", "status", "unavailable_reason", "http_status", "content_type", "text", "truncated", "fetched_at") SELECT "id", "run_id", "url", "normalized_url", "final_url", "source_type", "status", "unavailable_reason", "http_status", "content_type", "text", "truncated", "fetched_at" FROM `snapshots`;--> statement-breakpoint
DROP TABLE `snapshots`;--> statement-breakpoint
ALTER TABLE `__new_snapshots` RENAME TO `snapshots`;--> statement-breakpoint
CREATE UNIQUE INDEX `snapshots_run_url_uq` ON `snapshots` (`run_id`,`normalized_url`);