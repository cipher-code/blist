CREATE TABLE `bl_sms_campaigns` (
	`id` text PRIMARY KEY NOT NULL,
	`actor` text NOT NULL,
	`connection` text NOT NULL,
	`device` text NOT NULL,
	`device_name` text NOT NULL,
	`message` text NOT NULL,
	`fingerprint` text NOT NULL,
	`skip_telegram` integer DEFAULT 0 NOT NULL,
	`created` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bl_sms_recipients` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign` text NOT NULL,
	`phone` text NOT NULL,
	`name` text NOT NULL,
	`message` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`remote_id` text,
	`error` text,
	`invite_hash` text NOT NULL,
	`invite_expires` text NOT NULL,
	`claimed_by` text,
	`created` text NOT NULL,
	`updated` text NOT NULL,
	FOREIGN KEY (`campaign`) REFERENCES `bl_sms_campaigns`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bl_sms_recipients_invite_hash_unique` ON `bl_sms_recipients` (`invite_hash`);--> statement-breakpoint
CREATE INDEX `bl_sms_campaign_status` ON `bl_sms_recipients` (`campaign`,`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `bl_sms_campaign_phone` ON `bl_sms_recipients` (`campaign`,`phone`);