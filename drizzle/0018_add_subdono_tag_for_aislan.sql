DELETE FROM `settings` WHERE `key` = 'community_subdono';
--> statement-breakpoint
INSERT INTO `settings` (`key`, `value`) SELECT 'community_subdono', CAST(`id` AS TEXT) FROM `clients` WHERE `name` = 'Aislan' ORDER BY `id` ASC LIMIT 1;
