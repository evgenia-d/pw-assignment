PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_usage` (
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
	`searches` integer,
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
	CONSTRAINT "usage_cost_ck" CHECK(cost_micros is null or cost_micros >= 0),
	CONSTRAINT "usage_error_type_ck" CHECK(error_type is null or error_type in ('rate_limit', 'quota', 'server', 'network', 'timeout', 'client', 'invalid_response', 'run_ended'))
);
--> statement-breakpoint
INSERT INTO `__new_usage`("id", "run_id", "answer_id", "group_id", "step", "provider", "model_id", "input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens", "searches", "cost_micros", "ok", "error_type", "latency_ms", "created_at") SELECT "id", "run_id", "answer_id", "group_id", "step", "provider", "model_id", "input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens", "searches", "cost_micros", "ok", "error_type", "latency_ms", "created_at" FROM `usage`;--> statement-breakpoint
DROP TABLE `usage`;--> statement-breakpoint
ALTER TABLE `__new_usage` RENAME TO `usage`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `usage_run_idx` ON `usage` (`run_id`);--> statement-breakpoint
CREATE INDEX `usage_answer_idx` ON `usage` (`answer_id`);--> statement-breakpoint
CREATE INDEX `usage_group_idx` ON `usage` (`group_id`);