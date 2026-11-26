CREATE TABLE `activity` (
	`id` text PRIMARY KEY NOT NULL,
	`org` text NOT NULL,
	`actor` text NOT NULL,
	`action` text NOT NULL,
	`target` text NOT NULL,
	`detail` text NOT NULL,
	`created` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `activity_org` ON `activity` (`org`,`created`);--> statement-breakpoint
CREATE TABLE `files` (
	`id` text PRIMARY KEY NOT NULL,
	`org` text NOT NULL,
	`record` text NOT NULL,
	`name` text NOT NULL,
	`mime` text NOT NULL,
	`hash` text NOT NULL,
	`size` integer NOT NULL,
	`created` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `limits` (
	`id` text PRIMARY KEY NOT NULL,
	`count` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `members` (
	`id` text PRIMARY KEY NOT NULL,
	`org` text NOT NULL,
	`email` text NOT NULL,
	`role` text NOT NULL,
	`active` integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `member_org` ON `members` (`org`);--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`org` text NOT NULL,
	`message` text NOT NULL,
	`target` text NOT NULL,
	`read` integer DEFAULT 0 NOT NULL,
	`created` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `organizations` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`registration` text NOT NULL,
	`email` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`data` text DEFAULT '{}' NOT NULL,
	`verified_at` text,
	`created` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `org_registration` ON `organizations` (`registration`);--> statement-breakpoint
CREATE TABLE `records` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`org` text NOT NULL,
	`worker` text,
	`status` text NOT NULL,
	`data` text NOT NULL,
	`created` text NOT NULL,
	`updated` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `record_scope` ON `records` (`type`,`org`);--> statement-breakpoint
CREATE INDEX `record_worker` ON `records` (`worker`);--> statement-breakpoint
CREATE TABLE `security` (
	`id` text PRIMARY KEY NOT NULL,
	`secret` text NOT NULL,
	`enabled` integer DEFAULT 0 NOT NULL,
	`last_counter` integer DEFAULT 0 NOT NULL,
	`verified_until` text
);
--> statement-breakpoint
CREATE TABLE `tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`hash` text NOT NULL,
	`type` text NOT NULL,
	`org` text NOT NULL,
	`target` text NOT NULL,
	`email` text,
	`role` text,
	`expires` text NOT NULL,
	`used` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `token_hash` ON `tokens` (`hash`);