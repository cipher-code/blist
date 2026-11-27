CREATE TABLE `bl_settlements` (
	`id` text PRIMARY KEY NOT NULL,
	`entry` text NOT NULL,
	`message` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created` text NOT NULL,
	`reviewed` text,
	`comment` text,
	FOREIGN KEY (`entry`) REFERENCES `bl_entries`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `bl_settlement_entry` ON `bl_settlements` (`entry`,`created`);--> statement-breakpoint
CREATE UNIQUE INDEX `bl_settlement_open` ON `bl_settlements` (`entry`) WHERE "bl_settlements"."status" IN ('pending','accepted');