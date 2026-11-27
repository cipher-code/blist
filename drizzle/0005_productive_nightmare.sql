CREATE TABLE `bl_company_admin` (
	`company` text PRIMARY KEY NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`entry_limit` integer DEFAULT 50 NOT NULL,
	`updated` text NOT NULL,
	FOREIGN KEY (`company`) REFERENCES `bl_companies`(`id`) ON UPDATE no action ON DELETE no action
);
