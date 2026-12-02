CREATE TABLE `bl_phone_challenges` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`phone` text NOT NULL,
	`hash` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`expires` integer NOT NULL,
	`created` integer NOT NULL,
	`status` text DEFAULT 'sending' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `bl_phone_challenge_owner` ON `bl_phone_challenges` (`owner`,`created`);--> statement-breakpoint
CREATE INDEX `bl_phone_challenge_phone` ON `bl_phone_challenges` (`phone`,`created`);--> statement-breakpoint
CREATE TABLE `bl_phone_claims` (
	`phone` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`verified` text NOT NULL,
	`method` text NOT NULL,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bl_sms_group_members` (
	`group_id` text NOT NULL,
	`phone` text NOT NULL,
	`name` text NOT NULL,
	`created` text NOT NULL,
	FOREIGN KEY (`group_id`) REFERENCES `bl_sms_groups`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bl_sms_group_phone` ON `bl_sms_group_members` (`group_id`,`phone`);--> statement-breakpoint
CREATE INDEX `bl_sms_member_phone` ON `bl_sms_group_members` (`phone`);--> statement-breakpoint
CREATE TABLE `bl_sms_groups` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`skip_documents` integer DEFAULT 1 NOT NULL,
	`archived` integer DEFAULT 0 NOT NULL,
	`creator` text NOT NULL,
	`created` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `bl_companies` ADD `phone_verified` text;--> statement-breakpoint
CREATE UNIQUE INDEX `bl_company_verified_phone` ON `bl_companies` (`phone`) WHERE "bl_companies"."phone_verified" IS NOT NULL;--> statement-breakpoint
ALTER TABLE `bl_sms_campaigns` ADD `group_id` text;--> statement-breakpoint
ALTER TABLE `bl_sms_campaigns` ADD `kind` text DEFAULT 'invitation' NOT NULL;