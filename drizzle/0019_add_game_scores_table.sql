CREATE TABLE `game_scores` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`score` integer NOT NULL,
	`wave` integer NOT NULL,
	`kills` integer NOT NULL,
	`created_at` integer NOT NULL
);
