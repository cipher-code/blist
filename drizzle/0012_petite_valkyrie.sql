CREATE TABLE `bl_urgent_comments` (
	`id` text PRIMARY KEY NOT NULL,
	`entry` text NOT NULL,
	`company` text NOT NULL,
	`body` text NOT NULL,
	`created` text NOT NULL,
	FOREIGN KEY (`entry`) REFERENCES `bl_entries`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `bl_urgent_comment_entry` ON `bl_urgent_comments` (`entry`,`created`);--> statement-breakpoint
CREATE TABLE `bl_urgent_quota` (
	`company` text PRIMARY KEY NOT NULL,
	`entry` text NOT NULL,
	`created` integer NOT NULL
);

--> statement-breakpoint
INSERT INTO bl_urgent_quota (company,entry,created) SELECT e.company,e.id,CAST(strftime('%s',e.created) AS INTEGER)*1000 FROM bl_entries e WHERE e.urgent_reason IS NOT NULL AND e.id=(SELECT x.id FROM bl_entries x WHERE x.company=e.company AND x.urgent_reason IS NOT NULL ORDER BY x.created DESC,x.id DESC LIMIT 1) ON CONFLICT(company) DO NOTHING;
