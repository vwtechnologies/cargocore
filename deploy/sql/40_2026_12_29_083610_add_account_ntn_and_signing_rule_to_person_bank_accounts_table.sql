-- CargoCore ERP migration: 2026_12_29_083610_add_account_ntn_and_signing_rule_to_person_bank_accounts_table
-- Bank accounts: the NTN given to the bank, and the signing rule (any one signature, or both / all).
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'account_ntn') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `account_ntn` varchar(50) NULL AFTER `account_holder_cnic`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'person_bank_accounts' AND COLUMN_NAME = 'signing_rule') = 0,
  'ALTER TABLE `person_bank_accounts` ADD `signing_rule` varchar(40) NULL AFTER `third_signatory_type`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_29_083610_add_account_ntn_and_signing_rule_to_person_bank_accounts_table', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_29_083610_add_account_ntn_and_signing_rule_to_person_bank_accounts_table');
