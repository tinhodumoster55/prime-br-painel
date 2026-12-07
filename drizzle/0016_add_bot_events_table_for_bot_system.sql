CREATE TABLE IF NOT EXISTS `bot_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`channel` text NOT NULL DEFAULT '',
	`trigger` text NOT NULL DEFAULT '',
	`detail` text NOT NULL DEFAULT '',
	`created_at` integer NOT NULL
);
