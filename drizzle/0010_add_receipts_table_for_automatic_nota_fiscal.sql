CREATE TABLE `receipts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`payment_id` integer NOT NULL,
	`number` integer NOT NULL,
	`client_id` integer NOT NULL,
	`client_name` text NOT NULL,
	`plan_name` text DEFAULT '' NOT NULL,
	`amount_cents` integer NOT NULL,
	`method` text NOT NULL,
	`paid_at` text NOT NULL,
	`new_due_date` text NOT NULL,
	`company_name` text DEFAULT 'SOCIAL PRIME BR' NOT NULL,
	`pix_key` text DEFAULT '' NOT NULL,
	`pix_holder` text DEFAULT '' NOT NULL,
	`pix_bank` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `receipts_payment_id_unique` ON `receipts` (`payment_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `receipts_number_unique` ON `receipts` (`number`);
--> statement-breakpoint
INSERT INTO `receipts` (`payment_id`, `number`, `client_id`, `client_name`, `plan_name`, `amount_cents`, `method`, `paid_at`, `new_due_date`, `company_name`, `pix_key`, `pix_holder`, `pix_bank`, `created_at`)
SELECT p.`id`, p.`id`, p.`client_id`, p.`client_name`, COALESCE(c.`plan_name`, ''), p.`amount_cents`, p.`method`, p.`paid_at`, p.`new_due_date`,
COALESCE((SELECT `value` FROM `settings` WHERE `key` = 'company_name'), 'SOCIAL PRIME BR'),
COALESCE((SELECT `value` FROM `settings` WHERE `key` = 'pix_key'), ''),
COALESCE((SELECT `value` FROM `settings` WHERE `key` = 'pix_holder'), ''),
COALESCE((SELECT `value` FROM `settings` WHERE `key` = 'pix_bank'), ''),
p.`created_at`
FROM `payments` p
LEFT JOIN `clients` c ON c.`id` = p.`client_id`;
