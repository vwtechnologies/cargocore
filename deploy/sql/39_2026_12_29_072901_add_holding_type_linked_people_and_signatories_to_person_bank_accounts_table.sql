-- CargoCore ERP migration: 2026_12_29_072901_add_holding_type_linked_people_and_signatories_to_person_bank_accounts_table
-- Bank accounts: held as (individual, joint, company / firm), second and third linked people, and up to three signatories with CNIC and type.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'held_as') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `held_as` varchar(30) NULL AFTER `person_id`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'second_person_id') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `second_person_id` bigint(20) unsigned NULL AFTER `held_as`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'third_person_id') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `third_person_id` bigint(20) unsigned NULL AFTER `second_person_id`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'authorized_signatory_type') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `authorized_signatory_type` varchar(30) NULL AFTER `authorized_signatory_cnic`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'second_signatory_cnic') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `second_signatory_cnic` varchar(13) NULL AFTER `second_signatory_name`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'third_signatory_name') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `third_signatory_name` varchar(255) NULL AFTER `second_signatory_type`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'third_signatory_cnic') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `third_signatory_cnic` varchar(13) NULL AFTER `third_signatory_name`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'third_signatory_type') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `third_signatory_type` varchar(30) NULL AFTER `third_signatory_cnic`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND CONSTRAINT_NAME = 'person_bank_accounts_second_person_id_foreign') = 0,
  'ALTER TABLE `person_bank_accounts` ADD CONSTRAINT `person_bank_accounts_second_person_id_foreign` FOREIGN KEY (`second_person_id`) REFERENCES `people` (`id`)',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND CONSTRAINT_NAME = 'person_bank_accounts_third_person_id_foreign') = 0,
  'ALTER TABLE `person_bank_accounts` ADD CONSTRAINT `person_bank_accounts_third_person_id_foreign` FOREIGN KEY (`third_person_id`) REFERENCES `people` (`id`)',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_29_072901_add_holding_type_linked_people_and_signatories_to_person_bank_accounts_table', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_29_072901_add_holding_type_linked_people_and_signatories_to_person_bank_accounts_table');
