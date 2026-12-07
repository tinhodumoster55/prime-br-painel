CREATE TABLE `boletos` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`number` integer NOT NULL,
	`client_id` integer NOT NULL,
	`client_name` text NOT NULL,
	`plan_name` text DEFAULT '' NOT NULL,
	`amount_cents` integer NOT NULL,
	`previous_amount_cents` integer,
	`due_date` text NOT NULL,
	`company_name` text DEFAULT 'SOCIAL PRIME BR' NOT NULL,
	`pix_key` text DEFAULT '' NOT NULL,
	`pix_holder` text DEFAULT '' NOT NULL,
	`pix_bank` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
