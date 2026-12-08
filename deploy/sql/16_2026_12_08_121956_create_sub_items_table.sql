-- CargoCore ERP migration: 2026_12_08_121956_create_sub_items_table
-- Adds sub-items: the varieties of one item, each with a code the system gives it (SIT-000001), a name and a
-- description. They use the existing items.* permissions, so no permission changes are needed.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

CREATE TABLE IF NOT EXISTS `sub_items` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `code` varchar(50) NULL,
  `status` tinyint(1) NOT NULL DEFAULT '1',
  `version` int unsigned NOT NULL DEFAULT '1',
  `created_at` timestamp NULL,
  `updated_at` timestamp NULL,
  `deleted_at` timestamp NULL,
  `item_id` bigint unsigned NOT NULL,
  `name` varchar(255) NOT NULL,
  `description` text NULL,
  UNIQUE KEY `sub_items_code_unique` (`code`),
  KEY `sub_items_item_id_foreign` (`item_id`),
  KEY `sub_items_status_index` (`status`),
  KEY `sub_items_name_index` (`name`),
  CONSTRAINT `sub_items_item_id_foreign` FOREIGN KEY (`item_id`) REFERENCES `items` (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE 'utf8mb4_unicode_ci';

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_08_121956_create_sub_items_table', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_08_121956_create_sub_items_table');
