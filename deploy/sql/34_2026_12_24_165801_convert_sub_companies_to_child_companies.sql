-- CargoCore ERP migration: 2026_12_24_165801_convert_sub_companies_to_child_companies
-- There is now one kind of company. Every sub-company becomes a full company whose parent company is the company it
-- belonged to, so it can have its own NTN, STRN, contacts, owners and bank accounts. Its first contact and fax number
-- fill the company's own fields, and every contact and mobile number becomes a company contact (the first one primary).
-- Stock a sub-company held is moved to its new company, and its godown links become company links. The sub-company
-- tables are then dropped.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

SET @has_sub_companies = (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sub_companies');

SET @sql = IF(
  @has_sub_companies = 1 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'companies' AND COLUMN_NAME = 'converted_sub_company_id') = 0,
  'ALTER TABLE `companies` ADD `converted_sub_company_id` bigint(20) unsigned NULL, ADD UNIQUE INDEX `companies_converted_sub_company_id_unique` (`converted_sub_company_id`)',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  @has_sub_companies = 1,
  'INSERT INTO `companies` (`status`, `version`, `created_at`, `updated_at`, `deleted_at`, `name`, `address`, `contact_number`, `fax_number`, `website`, `is_default`, `parent_company_id`, `display_sequence`, `converted_sub_company_id`)
   SELECT `s`.`status`, 1, `s`.`created_at`, `s`.`updated_at`, `s`.`deleted_at`, `s`.`name`, `s`.`address`,
          LEFT(JSON_UNQUOTE(JSON_EXTRACT(`s`.`contact_numbers`, ''$[0]'')), 50), LEFT(JSON_UNQUOTE(JSON_EXTRACT(`s`.`fax_numbers`, ''$[0]'')), 50),
          `s`.`website`, 0, `s`.`company_id`,
          (SELECT COALESCE(MAX(`display_sequence`), 0) FROM `companies`) + ROW_NUMBER() OVER (ORDER BY `s`.`company_id`, `s`.`display_sequence`, `s`.`id`),
          `s`.`id`
   FROM `sub_companies` AS `s`
   WHERE NOT EXISTS (SELECT 1 FROM `companies` AS `c` WHERE `c`.`converted_sub_company_id` = `s`.`id`)',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  @has_sub_companies = 1,
  'UPDATE `companies` SET `code` = CONCAT(''COM-'', LPAD(`id`, 6, ''0'')) WHERE `converted_sub_company_id` IS NOT NULL AND `code` IS NULL',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  @has_sub_companies = 1,
  'INSERT INTO `company_contacts` (`company_id`, `status`, `version`, `created_at`, `updated_at`, `title`, `is_primary`, `number`, `display_sequence`)
   SELECT `numbers`.`company_id`, 1, 1, NOW(), NOW(), `numbers`.`title`, 0, `numbers`.`number`,
          ROW_NUMBER() OVER (PARTITION BY `numbers`.`company_id` ORDER BY `numbers`.`kind`, `numbers`.`position`)
   FROM (
       SELECT `c`.`id` AS `company_id`, 1 AS `kind`, `list`.`position`, ''Phone'' AS `title`, LEFT(`list`.`number`, 50) AS `number`
       FROM `companies` AS `c`
       JOIN `sub_companies` AS `s` ON `s`.`id` = `c`.`converted_sub_company_id`
       JOIN JSON_TABLE(COALESCE(`s`.`contact_numbers`, ''[]''), ''$[*]'' COLUMNS (`position` FOR ORDINALITY, `number` VARCHAR(255) PATH ''$'')) AS `list`
       UNION ALL
       SELECT `c`.`id`, 2, `list`.`position`, ''Mobile'', LEFT(`list`.`number`, 50)
       FROM `companies` AS `c`
       JOIN `sub_companies` AS `s` ON `s`.`id` = `c`.`converted_sub_company_id`
       JOIN JSON_TABLE(COALESCE(`s`.`mobile_numbers`, ''[]''), ''$[*]'' COLUMNS (`position` FOR ORDINALITY, `number` VARCHAR(255) PATH ''$'')) AS `list`
   ) AS `numbers`
   WHERE TRIM(`numbers`.`number`) <> ''''
     AND NOT EXISTS (SELECT 1 FROM `company_contacts` AS `existing` WHERE `existing`.`company_id` = `numbers`.`company_id`)',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  @has_sub_companies = 1,
  'UPDATE `company_contacts`
   JOIN (
       SELECT MIN(`cc`.`id`) AS `id`
       FROM `company_contacts` AS `cc`
       JOIN `companies` AS `c` ON `c`.`id` = `cc`.`company_id` AND `c`.`converted_sub_company_id` IS NOT NULL
       WHERE `cc`.`deleted_at` IS NULL
         AND NOT EXISTS (SELECT 1 FROM `company_contacts` AS `p` WHERE `p`.`company_id` = `cc`.`company_id` AND `p`.`is_primary` = 1 AND `p`.`deleted_at` IS NULL)
       GROUP BY `cc`.`company_id`
   ) AS `first` ON `first`.`id` = `company_contacts`.`id`
   SET `company_contacts`.`is_primary` = 1',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  @has_sub_companies = 1 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'stock_movements' AND COLUMN_NAME = 'sub_company_id') = 1,
  'UPDATE `stock_movements` JOIN `companies` ON `companies`.`converted_sub_company_id` = `stock_movements`.`sub_company_id` SET `stock_movements`.`company_id` = `companies`.`id`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'stock_movements' AND CONSTRAINT_NAME = 'stock_movements_sub_company_id_foreign') = 1,
  'ALTER TABLE `stock_movements` DROP FOREIGN KEY `stock_movements_sub_company_id_foreign`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'stock_movements' AND COLUMN_NAME = 'sub_company_id') = 1,
  'ALTER TABLE `stock_movements` DROP COLUMN `sub_company_id`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  @has_sub_companies = 1 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'godown_sub_company') = 1,
  'INSERT IGNORE INTO `company_godown` (`godown_id`, `company_id`, `created_at`, `updated_at`) SELECT `g`.`godown_id`, `c`.`id`, `g`.`created_at`, `g`.`updated_at` FROM `godown_sub_company` AS `g` JOIN `companies` AS `c` ON `c`.`converted_sub_company_id` = `g`.`sub_company_id`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

DROP TABLE IF EXISTS `godown_sub_company`;
DROP TABLE IF EXISTS `sub_companies`;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'companies' AND COLUMN_NAME = 'converted_sub_company_id') = 1,
  'ALTER TABLE `companies` DROP INDEX `companies_converted_sub_company_id_unique`, DROP COLUMN `converted_sub_company_id`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_24_165801_convert_sub_companies_to_child_companies', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_24_165801_convert_sub_companies_to_child_companies');
