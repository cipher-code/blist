CREATE TABLE `bl_email_challenges` (
	`id` text PRIMARY KEY NOT NULL,
	`purpose` text NOT NULL,
	`target` text NOT NULL,
	`hash` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`expires` integer NOT NULL,
	`created` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `bl_email_challenge_target` ON `bl_email_challenges` (`purpose`,`target`);--> statement-breakpoint
CREATE INDEX `bl_email_challenge_expiry` ON `bl_email_challenges` (`expires`);