-- CargoCore ERP migration: 2026_12_02_102410_replace_categories_with_category_on_bank_statements_table
-- Each bank statement now records exactly one account category: the type of money it holds (our account, cheque,
-- company ...), so statements, balances and ledgers can be split by it. Statements tagged with several categories
-- keep the first one in the standard order: our account, cheque, beneficiary, employee, company, other.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'bank_statements' AND COLUMN_NAME = 'category') = 0,
  'ALTER TABLE `bank_statements` ADD `category` varchar(32) NULL AFTER `person_classification_id`, ADD INDEX `bank_statements_category_index` (`category`)',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'bank_statements' AND COLUMN_NAME = 'categories') = 1,
  'UPDATE `bank_statements` SET `category` = CASE
     WHEN JSON_CONTAINS(`categories`, ''"is_our_account"'') THEN ''is_our_account''
     WHEN JSON_CONTAINS(`categories`, ''"is_cheque"'') THEN ''is_cheque''
     WHEN JSON_CONTAINS(`categories`, ''"is_beneficiary"'') THEN ''is_beneficiary''
     WHEN JSON_CONTAINS(`categories`, ''"is_employee"'') THEN ''is_employee''
     WHEN JSON_CONTAINS(`categories`, ''"is_company"'') THEN ''is_company''
     WHEN JSON_CONTAINS(`categories`, ''"is_other"'') THEN ''is_other''
   END WHERE `category` IS NULL',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'bank_statements' AND COLUMN_NAME = 'categories') = 1,
  'ALTER TABLE `bank_statements` DROP COLUMN `categories`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_02_102410_replace_categories_with_category_on_bank_statements_table', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_02_102410_replace_categories_with_category_on_bank_statements_table');
