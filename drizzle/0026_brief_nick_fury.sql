CREATE TABLE `bl_sms_dispatch` (
	`connection` text PRIMARY KEY NOT NULL,
	`next_allowed` integer DEFAULT 0 NOT NULL,
	`lease_until` integer DEFAULT 0 NOT NULL,
	`token` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `bl_sms_campaigns` ADD `interval_seconds` integer DEFAULT 2 NOT NULL;