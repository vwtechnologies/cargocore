-- CargoCore ERP migration: 2026_12_27_065427_add_unit_cost_to_stock_movements_table
-- The rate per unit a company paid for stock coming into a godown, so stock can be valued per company.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'stock_movements' AND COLUMN_NAME = 'unit_cost') = 0,
  'ALTER TABLE `stock_movements` ADD `unit_cost` decimal(15,2) NULL AFTER `quantity`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_27_065427_add_unit_cost_to_stock_movements_table', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_27_065427_add_unit_cost_to_stock_movements_table');
