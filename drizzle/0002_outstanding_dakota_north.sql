ALTER TABLE `answers` ADD `extract_error` text;--> statement-breakpoint
ALTER TABLE `runs` ADD `claims_rejected` integer DEFAULT 0 NOT NULL;