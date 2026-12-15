-- CargoCore ERP migration: 2026_12_15_124232_add_default_rates_to_sub_items_table
-- Adds a default Carry rate and a default Mall rate to each sub-item. Existing sub-items get 0.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

ALTER TABLE `sub_items`
  ADD COLUMN IF NOT EXISTS `carry_rate` decimal(19,2) NOT NULL DEFAULT 0 AFTER `description`,
  ADD COLUMN IF NOT EXISTS `mall_rate` decimal(19,2) NOT NULL DEFAULT 0 AFTER `carry_rate`;

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_15_124232_add_default_rates_to_sub_items_table', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_15_124232_add_default_rates_to_sub_items_table');
