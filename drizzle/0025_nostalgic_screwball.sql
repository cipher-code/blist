CREATE TABLE `bl_admin_pins` (
	`company` text PRIMARY KEY NOT NULL,
	`digits` integer DEFAULT 4 NOT NULL,
	`salt` text NOT NULL,
	`hash` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`locked_until` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE `bl_companies` ADD `deleted_at` text;--> statement-breakpoint
ALTER TABLE `bl_companies` ADD `deleted_status` text;