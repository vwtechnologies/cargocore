-- CargoCore ERP migration: 2026_11_30_075858_create_settings_table
-- Adds system settings (used for Appearance) and the appearance.view / appearance.update permissions.
-- No role receives the new permissions; Super Admin has every permission automatically.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

CREATE TABLE IF NOT EXISTS `settings` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `key` varchar(255) NOT NULL,
  `value` json NOT NULL,
  `version` int unsigned NOT NULL DEFAULT '0',
  `updated_by` bigint unsigned NULL,
  `created_at` timestamp NULL,
  `updated_at` timestamp NULL,
  UNIQUE KEY `settings_key_unique` (`key`),
  KEY `settings_updated_by_foreign` (`updated_by`),
  CONSTRAINT `settings_updated_by_foreign` FOREIGN KEY (`updated_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) DEFAULT CHARACTER SET utf8mb4 COLLATE 'utf8mb4_unicode_ci';

INSERT IGNORE INTO `permissions` (`name`) VALUES ('appearance.view'), ('appearance.update');

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_11_30_075858_create_settings_table', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_11_30_075858_create_settings_table');
