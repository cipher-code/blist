CREATE TABLE `bl_acquaintances` (
	`worker` text NOT NULL,
	`company` text NOT NULL,
	`created` text NOT NULL,
	FOREIGN KEY (`worker`) REFERENCES `bl_workers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`company`) REFERENCES `bl_companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bl_acquaintance_company` ON `bl_acquaintances` (`worker`,`company`);