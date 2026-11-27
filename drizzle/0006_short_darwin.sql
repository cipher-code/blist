CREATE TABLE `bl_auth_sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`expires` integer NOT NULL,
	`created` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `bl_google_users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `bl_auth_session_expiry` ON `bl_auth_sessions` (`expires`);--> statement-breakpoint
CREATE TABLE `bl_google_users` (
	`subject` text PRIMARY KEY NOT NULL,
	`id` text NOT NULL,
	`email` text NOT NULL,
	`created` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bl_google_users_id_unique` ON `bl_google_users` (`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `bl_google_users_email_unique` ON `bl_google_users` (`email`);--> statement-breakpoint
CREATE TABLE `bl_oauth_flows` (
	`state_hash` text PRIMARY KEY NOT NULL,
	`verifier` text NOT NULL,
	`nonce` text NOT NULL,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `bl_oauth_flow_expiry` ON `bl_oauth_flows` (`expires`);