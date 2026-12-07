CREATE TABLE `voice_bans` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`channel` text NOT NULL,
	`word` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `voice_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`speaker` text NOT NULL,
	`word` text DEFAULT '' NOT NULL,
	`channel` text NOT NULL,
	`transcript` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
