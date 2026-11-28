CREATE TABLE `bl_google_contacts` (
	`company` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`refresh` text NOT NULL,
	`last_sync` text,
	`page_token` text,
	`sync_token` text,
	`locked_until` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bl_support_messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`thread` text NOT NULL,
	`actor` text NOT NULL,
	`client_id` text NOT NULL,
	`kind` text NOT NULL,
	`text` text NOT NULL,
	`created` text NOT NULL,
	FOREIGN KEY (`thread`) REFERENCES `bl_support_threads`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bl_support_request` ON `bl_support_messages` (`actor`,`client_id`);--> statement-breakpoint
CREATE INDEX `bl_support_history` ON `bl_support_messages` (`thread`,`id`);--> statement-breakpoint
CREATE TABLE `bl_support_threads` (
	`id` text PRIMARY KEY NOT NULL,
	`company` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`updated` text NOT NULL,
	`user_read` integer DEFAULT 0 NOT NULL,
	`operator_read` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bl_support_threads_company_unique` ON `bl_support_threads` (`company`);--> statement-breakpoint
ALTER TABLE `bl_contacts` ADD `google_name` text;--> statement-breakpoint
ALTER TABLE `bl_contacts` ADD `google_phone` text;--> statement-breakpoint
ALTER TABLE `bl_contacts` ADD `google_birthday` text;--> statement-breakpoint
ALTER TABLE `bl_oauth_flows` ADD `purpose` text DEFAULT 'login' NOT NULL;--> statement-breakpoint
ALTER TABLE `bl_oauth_flows` ADD `owner` text;