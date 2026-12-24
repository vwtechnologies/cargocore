-- CargoCore ERP migration: 2026_12_23_075103_create_trade_parties_table
-- Trade parties: the companies we trade with (exporters, consignees, beneficiaries, clients), shared by all our
-- companies. A party is a company from Companies with its party types; its address, contacts, owners and bank
-- accounts come from the company. Bank accounts get an A/C currency, and people get a passport number for owner
-- details. Roles that can work with godowns get the same rights on trade parties, and the Admin role gets every
-- trade party right.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

CREATE TABLE IF NOT EXISTS `trade_parties` (
 `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
 `code` varchar(50) DEFAULT NULL,
 `company_id` bigint(20) unsigned NOT NULL,
 `party_types` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL CHECK (json_valid(`party_types`)),
 `status` tinyint(1) NOT NULL DEFAULT 1,
 `display_sequence` int(10) unsigned NOT NULL DEFAULT 0,
 `version` int(10) unsigned NOT NULL DEFAULT 1,
 `created_at` timestamp NULL DEFAULT NULL,
 `updated_at` timestamp NULL DEFAULT NULL,
 `deleted_at` timestamp NULL DEFAULT NULL,
 PRIMARY KEY (`id`),
 UNIQUE KEY `trade_parties_code_unique` (`code`),
 KEY `trade_parties_company_id_foreign` (`company_id`),
 KEY `trade_parties_status_index` (`status`),
 KEY `trade_parties_display_sequence_index` (`display_sequence`),
 CONSTRAINT `trade_parties_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'currency') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `currency` varchar(10) NULL AFTER `account_type`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'people' AND COLUMN_NAME = 'passport_number') = 0,
  'ALTER TABLE `people` ADD `passport_number` varchar(50) NULL AFTER `cnic`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

INSERT IGNORE INTO `permissions` (`name`) VALUES
  ('trade-parties.view'),
  ('trade-parties.create'),
  ('trade-parties.update'),
  ('trade-parties.delete'),
  ('trade-parties.authorize_self'),
  ('trade-parties.input_authorized'),
  ('trade-parties.authorize_others');

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'godowns.view'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'trade-parties.view';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'godowns.create'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'trade-parties.create';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'godowns.update'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'trade-parties.update';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'godowns.delete'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'trade-parties.delete';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'godowns.authorize_self'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'trade-parties.authorize_self';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'godowns.input_authorized'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'trade-parties.input_authorized';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'godowns.authorize_others'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'trade-parties.authorize_others';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT `permissions`.`id`, `roles`.`id`
FROM `permissions`
JOIN `roles` ON `roles`.`name` = 'Admin'
WHERE `permissions`.`name` LIKE 'trade-parties.%';

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_23_075103_create_trade_parties_table', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_23_075103_create_trade_parties_table');
