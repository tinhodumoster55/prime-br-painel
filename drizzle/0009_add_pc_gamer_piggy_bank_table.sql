CREATE TABLE `pc_gamer_entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`payment_id` integer NOT NULL,
	`client_name` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pc_gamer_entries_payment_id_unique` ON `pc_gamer_entries` (`payment_id`);
--> statement-breakpoint
INSERT INTO `pc_gamer_entries` (`payment_id`, `client_name`, `amount_cents`, `created_at`)
SELECT `id`, `client_name`, `amount_cents`, `created_at` FROM `payments`;
