-- CargoCore ERP migration: 2026_12_29_071114_add_parent_names_and_second_signatory_to_people_and_person_bank_accounts
-- People: mother's name. Bank accounts: father and mother names, second signatory name and type.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'people' AND COLUMN_NAME = 'mother_name') = 0,
  'ALTER TABLE `people` ADD `mother_name` varchar(255) NULL AFTER `father_husband_name`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'father_name') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `father_name` varchar(255) NULL AFTER `account_holder_cnic`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'mother_name') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `mother_name` varchar(255) NULL AFTER `father_name`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'second_signatory_name') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `second_signatory_name` varchar(255) NULL AFTER `authorized_signatory_cnic`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'second_signatory_type') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `second_signatory_type` varchar(30) NULL AFTER `second_signatory_name`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_29_071114_add_parent_names_and_second_signatory_to_people_and_person_bank_accounts', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_29_071114_add_parent_names_and_second_signatory_to_people_and_person_bank_accounts');
