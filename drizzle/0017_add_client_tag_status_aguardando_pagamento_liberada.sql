ALTER TABLE `clients` ADD COLUMN `tag_status` text DEFAULT 'aguardando_pagamento' NOT NULL;
--> statement-breakpoint
UPDATE `clients` SET `tag_status` = 'liberada' WHERE `id` IN (SELECT DISTINCT `client_id` FROM `payments`);
