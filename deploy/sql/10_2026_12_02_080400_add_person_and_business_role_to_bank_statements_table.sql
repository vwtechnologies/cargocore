-- CargoCore ERP migration: 2026_12_02_080400_add_person_and_business_role_to_bank_statements_table
-- Records which person and which of that person's business roles each bank statement was imported for,
-- so ledgers can later be kept per person and per business role. Statements imported earlier stay empty.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'bank_statements' AND COLUMN_NAME = 'person_id') = 0,
  'ALTER TABLE `bank_statements` ADD `person_id` bigint unsigned NULL AFTER `person_bank_account_id`, ADD CONSTRAINT `bank_statements_person_id_foreign` FOREIGN KEY (`person_id`) REFERENCES `people` (`id`) ON DELETE RESTRICT',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'bank_statements' AND COLUMN_NAME = 'person_classification_id') = 0,
  'ALTER TABLE `bank_statements` ADD `person_classification_id` bigint unsigned NULL AFTER `person_id`, ADD CONSTRAINT `bank_statements_person_classification_id_foreign` FOREIGN KEY (`person_classification_id`) REFERENCES `person_classifications` (`id`) ON DELETE RESTRICT',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_02_080400_add_person_and_business_role_to_bank_statements_table', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_02_080400_add_person_and_business_role_to_bank_statements_table');
