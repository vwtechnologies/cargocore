-- CargoCore ERP migration: 2026_12_08_133156_create_stock_movements_table
-- Adds stock movements: goods coming into and going out of each godown, per company (and sub-company) and item
-- (and sub-item). Stocking in links the company to the godown; the link is removed when its stock runs out, while
-- the movement history is kept. Uses the existing godowns.update permission, so no permission changes are needed.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

CREATE TABLE IF NOT EXISTS `stock_movements` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `movement_date` date NOT NULL,
  `godown_id` bigint unsigned NOT NULL,
  `company_id` bigint unsigned NOT NULL,
  `sub_company_id` bigint unsigned NULL,
  `item_id` bigint unsigned NOT NULL,
  `sub_item_id` bigint unsigned NULL,
  `direction` varchar(3) NOT NULL,
  `quantity` decimal(15,3) NOT NULL,
  `notes` varchar(1000) NULL,
  `created_by` bigint unsigned NULL,
  `status` tinyint(1) NOT NULL DEFAULT '1',
  `version` int unsigned NOT NULL DEFAULT '1',
  `created_at` timestamp NULL,
  `updated_at` timestamp NULL,
  `deleted_at` timestamp NULL,
  KEY `stock_movements_company_id_foreign` (`company_id`),
  KEY `stock_movements_sub_company_id_foreign` (`sub_company_id`),
  KEY `stock_movements_item_id_foreign` (`item_id`),
  KEY `stock_movements_sub_item_id_foreign` (`sub_item_id`),
  KEY `stock_movements_created_by_foreign` (`created_by`),
  KEY `stock_movements_godown_id_company_id_item_id_index` (`godown_id`, `company_id`, `item_id`),
  KEY `stock_movements_movement_date_index` (`movement_date`),
  KEY `stock_movements_status_index` (`status`),
  CONSTRAINT `stock_movements_godown_id_foreign` FOREIGN KEY (`godown_id`) REFERENCES `godowns` (`id`),
  CONSTRAINT `stock_movements_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`),
  CONSTRAINT `stock_movements_sub_company_id_foreign` FOREIGN KEY (`sub_company_id`) REFERENCES `sub_companies` (`id`),
  CONSTRAINT `stock_movements_item_id_foreign` FOREIGN KEY (`item_id`) REFERENCES `items` (`id`),
  CONSTRAINT `stock_movements_sub_item_id_foreign` FOREIGN KEY (`sub_item_id`) REFERENCES `sub_items` (`id`),
  CONSTRAINT `stock_movements_created_by_foreign` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE 'utf8mb4_unicode_ci';

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_08_133156_create_stock_movements_table', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_08_133156_create_stock_movements_table');
