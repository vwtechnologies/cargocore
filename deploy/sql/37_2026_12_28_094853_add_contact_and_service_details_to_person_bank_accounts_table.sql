-- CargoCore ERP migration: 2026_12_28_094853_add_contact_and_service_details_to_person_bank_accounts_table
-- Bank accounts: opening date, mobile number 2, contact numbers 1-3, account email, SMS numbers with/without balance,
-- internet banking links, login username, status and types, email statement periods and SMS alert.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'account_opening_date') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `account_opening_date` date NULL AFTER `opening_balance_date`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'mobile_number_2') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `mobile_number_2` varchar(50) NULL AFTER `mobile_number`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'contact_number_1') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `contact_number_1` varchar(50) NULL AFTER `mobile_number_2`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'contact_number_2') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `contact_number_2` varchar(50) NULL AFTER `contact_number_1`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'contact_number_3') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `contact_number_3` varchar(50) NULL AFTER `contact_number_2`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'account_email') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `account_email` varchar(255) NULL AFTER `contact_number_3`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'sms_number_1') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `sms_number_1` varchar(50) NULL AFTER `account_email`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'sms_number_1_with_balance') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `sms_number_1_with_balance` tinyint(1) NOT NULL DEFAULT 0 AFTER `sms_number_1`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'sms_number_2') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `sms_number_2` varchar(50) NULL AFTER `sms_number_1_with_balance`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'sms_number_2_with_balance') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `sms_number_2_with_balance` tinyint(1) NOT NULL DEFAULT 0 AFTER `sms_number_2`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'internet_banking_link_1') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `internet_banking_link_1` varchar(255) NULL AFTER `sms_number_2_with_balance`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'internet_banking_link_2') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `internet_banking_link_2` varchar(255) NULL AFTER `internet_banking_link_1`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'internet_banking_link_3') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `internet_banking_link_3` varchar(255) NULL AFTER `internet_banking_link_2`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'internet_banking_username') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `internet_banking_username` varchar(100) NULL AFTER `internet_banking_link_3`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'internet_banking_status') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `internet_banking_status` varchar(30) NULL AFTER `internet_banking_username`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'internet_banking_types') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `internet_banking_types` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL CHECK (json_valid(`internet_banking_types`)) AFTER `internet_banking_status`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'email_statement_periods') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `email_statement_periods` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL CHECK (json_valid(`email_statement_periods`)) AFTER `internet_banking_types`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'sms_alert') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `sms_alert` varchar(20) NULL AFTER `email_statement_periods`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_28_094853_add_contact_and_service_details_to_person_bank_accounts_table', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_28_094853_add_contact_and_service_details_to_person_bank_accounts_table');
