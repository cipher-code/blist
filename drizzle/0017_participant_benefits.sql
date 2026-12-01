PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_bl_urgent_quota` (
	`company` text NOT NULL,
	`entry` text PRIMARY KEY NOT NULL,
	`created` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_bl_urgent_quota`("company", "entry", "created") SELECT "company", "entry", "created" FROM `bl_urgent_quota`;--> statement-breakpoint
DROP TABLE `bl_urgent_quota`;--> statement-breakpoint
ALTER TABLE `__new_bl_urgent_quota` RENAME TO `bl_urgent_quota`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
ALTER TABLE `bl_company_admin` ADD `participant` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
INSERT INTO bl_urgent_quota (company,entry,created) SELECT company,id,CAST(strftime('%s',created) AS INTEGER)*1000 FROM bl_entries WHERE urgent_reason IS NOT NULL ON CONFLICT(entry) DO NOTHING;
