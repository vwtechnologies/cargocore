-- CargoCore ERP migration: 2026_12_27_065426_add_parent_link_to_companies_table
-- How a company with a parent relates to it: 'group' rolls up into the parent's totals, 'linked' keeps separate books.
-- Existing sub-companies start as group companies.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'companies' AND COLUMN_NAME = 'parent_link') = 0,
  'ALTER TABLE `companies` ADD `parent_link` varchar(10) NULL AFTER `parent_company_id`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

UPDATE `companies` SET `parent_link` = 'group' WHERE `parent_company_id` IS NOT NULL AND `parent_link` IS NULL;

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_27_065426_add_parent_link_to_companies_table', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_27_065426_add_parent_link_to_companies_table');
