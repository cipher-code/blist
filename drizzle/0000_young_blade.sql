CREATE TABLE `bl_audit` (
	`id` text PRIMARY KEY NOT NULL,
	`company` text NOT NULL,
	`actor` text NOT NULL,
	`action` text NOT NULL,
	`target` text NOT NULL,
	`created` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bl_companies` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`registration` text NOT NULL,
	`phone` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`reason` text,
	`created` text NOT NULL,
	`reviewed` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bl_company_email` ON `bl_companies` (`email`);--> statement-breakpoint
CREATE UNIQUE INDEX `bl_company_registration` ON `bl_companies` (`registration`);--> statement-breakpoint
CREATE TABLE `bl_contacts` (
	`id` text PRIMARY KEY NOT NULL,
	`company` text NOT NULL,
	`source_key` text NOT NULL,
	`source` text NOT NULL,
	`name` text NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`birthday` text,
	`created` text NOT NULL,
	`updated` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bl_contact_source` ON `bl_contacts` (`company`,`source_key`);--> statement-breakpoint
CREATE TABLE `bl_digests` (
	`id` text PRIMARY KEY NOT NULL,
	`company` text NOT NULL,
	`day` text NOT NULL,
	`recipient` text NOT NULL,
	`count` integer NOT NULL,
	`urgent_count` integer NOT NULL,
	`entry_ids` text NOT NULL,
	`email_status` text DEFAULT 'pending' NOT NULL,
	`message_id` text,
	`claimed` text,
	`sent` text,
	`error` text,
	`created` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bl_digest_day` ON `bl_digests` (`company`,`day`);--> statement-breakpoint
CREATE TABLE `bl_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`worker` text NOT NULL,
	`company` text NOT NULL,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`event_date` text NOT NULL,
	`kind` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`urgent` integer DEFAULT 0 NOT NULL,
	`urgent_reason` text,
	`urgent_until` text,
	`moderation_reason` text,
	`created` text NOT NULL,
	`approved` text,
	`reviewed` text
);
--> statement-breakpoint
CREATE INDEX `bl_entry_worker` ON `bl_entries` (`worker`,`status`);--> statement-breakpoint
CREATE INDEX `bl_entry_company` ON `bl_entries` (`company`,`status`);--> statement-breakpoint
CREATE INDEX `bl_entry_approved` ON `bl_entries` (`approved`);--> statement-breakpoint
CREATE TABLE `bl_limits` (
	`id` text PRIMARY KEY NOT NULL,
	`count` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bl_materials` (
	`id` text PRIMARY KEY NOT NULL,
	`entry` text NOT NULL,
	`company` text NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`size` integer NOT NULL,
	`hash` text NOT NULL,
	`created` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bl_notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`company` text NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`read` integer DEFAULT 0 NOT NULL,
	`created` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bl_digest_runs` (
	`day` text PRIMARY KEY NOT NULL,
	`entries` integer NOT NULL,
	`companies` integer NOT NULL,
	`created` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bl_workers` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`normal_name` text NOT NULL,
	`birthday` text NOT NULL,
	`phone` text NOT NULL,
	`identity_key` text NOT NULL,
	`creator` text NOT NULL,
	`created` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bl_worker_identity` ON `bl_workers` (`identity_key`);--> statement-breakpoint
CREATE INDEX `bl_worker_name` ON `bl_workers` (`normal_name`);