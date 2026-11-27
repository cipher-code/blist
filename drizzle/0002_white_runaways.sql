CREATE TABLE `bl_company_verification` (
	`company` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`telegram_sender` text,
	`received` text,
	FOREIGN KEY (`company`) REFERENCES `bl_companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bl_company_verification_code_unique` ON `bl_company_verification` (`code`);--> statement-breakpoint
CREATE UNIQUE INDEX `bl_company_verification_telegram_sender_unique` ON `bl_company_verification` (`telegram_sender`);--> statement-breakpoint
CREATE TABLE `bl_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bl_telegram_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`company` text NOT NULL,
	FOREIGN KEY (`company`) REFERENCES `bl_companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `bl_company_verification` (`company`, `code`)
SELECT `id`, lower(hex(randomblob(16))) FROM `bl_companies` WHERE `status` = 'pending';
