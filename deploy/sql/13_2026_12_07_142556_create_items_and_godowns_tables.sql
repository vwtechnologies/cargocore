-- CargoCore ERP migration: 2026_12_07_142556_create_items_and_godowns_tables
-- Adds items (a code given by the system, a name and a description) and godowns (warehouses in a city, with an
-- address, linked to the companies and sub-companies that use them). Also adds the items.* and godowns.*
-- permissions, granted to the Admin role. Super Admin has every permission automatically.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

CREATE TABLE IF NOT EXISTS `items` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `code` varchar(50) NULL,
  `status` tinyint(1) NOT NULL DEFAULT '1',
  `version` int unsigned NOT NULL DEFAULT '1',
  `created_at` timestamp NULL,
  `updated_at` timestamp NULL,
  `deleted_at` timestamp NULL,
  `name` varchar(255) NOT NULL,
  `description` text NULL,
  UNIQUE KEY `items_code_unique` (`code`),
  KEY `items_status_index` (`status`),
  KEY `items_name_index` (`name`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE 'utf8mb4_unicode_ci';

CREATE TABLE IF NOT EXISTS `godowns` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `code` varchar(50) NULL,
  `status` tinyint(1) NOT NULL DEFAULT '1',
  `version` int unsigned NOT NULL DEFAULT '1',
  `created_at` timestamp NULL,
  `updated_at` timestamp NULL,
  `deleted_at` timestamp NULL,
  `name` varchar(255) NOT NULL,
  `city_id` bigint unsigned NOT NULL,
  `address` text NULL,
  UNIQUE KEY `godowns_code_unique` (`code`),
  KEY `godowns_status_index` (`status`),
  KEY `godowns_name_index` (`name`),
  CONSTRAINT `godowns_city_id_foreign` FOREIGN KEY (`city_id`) REFERENCES `cities` (`id`) ON DELETE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE 'utf8mb4_unicode_ci';

CREATE TABLE IF NOT EXISTS `company_godown` (
  `godown_id` bigint unsigned NOT NULL,
  `company_id` bigint unsigned NOT NULL,
  `created_at` timestamp NULL,
  `updated_at` timestamp NULL,
  PRIMARY KEY (`godown_id`, `company_id`),
  CONSTRAINT `company_godown_godown_id_foreign` FOREIGN KEY (`godown_id`) REFERENCES `godowns` (`id`) ON DELETE CASCADE,
  CONSTRAINT `company_godown_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE 'utf8mb4_unicode_ci';

CREATE TABLE IF NOT EXISTS `godown_sub_company` (
  `godown_id` bigint unsigned NOT NULL,
  `sub_company_id` bigint unsigned NOT NULL,
  `created_at` timestamp NULL,
  `updated_at` timestamp NULL,
  PRIMARY KEY (`godown_id`, `sub_company_id`),
  CONSTRAINT `godown_sub_company_godown_id_foreign` FOREIGN KEY (`godown_id`) REFERENCES `godowns` (`id`) ON DELETE CASCADE,
  CONSTRAINT `godown_sub_company_sub_company_id_foreign` FOREIGN KEY (`sub_company_id`) REFERENCES `sub_companies` (`id`) ON DELETE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE 'utf8mb4_unicode_ci';

INSERT IGNORE INTO `permissions` (`name`) VALUES
  ('items.view'), ('items.create'), ('items.update'), ('items.delete'),
  ('godowns.view'), ('godowns.create'), ('godowns.update'), ('godowns.delete');

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT `permissions`.`id`, `roles`.`id`
FROM `permissions` CROSS JOIN `roles`
WHERE `roles`.`name` = 'Admin'
  AND `permissions`.`name` IN ('items.view', 'items.create', 'items.update', 'items.delete',
                               'godowns.view', 'godowns.create', 'godowns.update', 'godowns.delete');

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_07_142556_create_items_and_godowns_tables', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_07_142556_create_items_and_godowns_tables');
