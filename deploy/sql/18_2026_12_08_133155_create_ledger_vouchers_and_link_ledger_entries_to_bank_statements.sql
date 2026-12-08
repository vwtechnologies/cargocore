-- CargoCore ERP migration: 2026_12_08_133155_create_ledger_vouchers_and_link_ledger_entries_to_bank_statements
-- Brings bank statements and ledgers together. Payments are saved as vouchers whose lines can be split across
-- parties, khatas and banks and edited later. Each ledger entry now records the bank the money went through and,
-- separately, the party's own bank account, plus the bank statement rows it accounts for and a bank-side comment.
-- Statements count the rows skipped as already imported. Existing entries each get their own voucher, and the
-- bank account they named moves to the party's bank account.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

CREATE TABLE IF NOT EXISTS `ledger_vouchers` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `entry_date` date NOT NULL,
  `direction` varchar(10) NOT NULL,
  `combine_bank` tinyint(1) NOT NULL DEFAULT '0',
  `combine_party` tinyint(1) NOT NULL DEFAULT '0',
  `created_by` bigint unsigned NULL,
  `updated_by` bigint unsigned NULL,
  `status` tinyint(1) NOT NULL DEFAULT '1',
  `version` int unsigned NOT NULL DEFAULT '1',
  `created_at` timestamp NULL,
  `updated_at` timestamp NULL,
  `deleted_at` timestamp NULL,
  KEY `ledger_vouchers_created_by_foreign` (`created_by`),
  KEY `ledger_vouchers_updated_by_foreign` (`updated_by`),
  KEY `ledger_vouchers_entry_date_index` (`entry_date`),
  KEY `ledger_vouchers_status_index` (`status`),
  CONSTRAINT `ledger_vouchers_created_by_foreign` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `ledger_vouchers_updated_by_foreign` FOREIGN KEY (`updated_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE 'utf8mb4_unicode_ci';

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ledger_entries' AND COLUMN_NAME = 'ledger_voucher_id') = 0,
  'ALTER TABLE `ledger_entries` ADD `ledger_voucher_id` bigint unsigned NULL AFTER `id`, ADD CONSTRAINT `ledger_entries_ledger_voucher_id_foreign` FOREIGN KEY (`ledger_voucher_id`) REFERENCES `ledger_vouchers` (`id`) ON DELETE RESTRICT',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ledger_entries' AND COLUMN_NAME = 'party_bank_account_id') = 0,
  'ALTER TABLE `ledger_entries` ADD `party_bank_account_id` bigint unsigned NULL AFTER `person_bank_account_id`, ADD CONSTRAINT `ledger_entries_party_bank_account_id_foreign` FOREIGN KEY (`party_bank_account_id`) REFERENCES `person_bank_accounts` (`id`) ON DELETE RESTRICT',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ledger_entries' AND COLUMN_NAME = 'bank_statement_line_id') = 0,
  'ALTER TABLE `ledger_entries` ADD `bank_statement_line_id` bigint unsigned NULL AFTER `party_bank_account_id`, ADD CONSTRAINT `ledger_entries_bank_statement_line_id_foreign` FOREIGN KEY (`bank_statement_line_id`) REFERENCES `bank_statement_lines` (`id`) ON DELETE SET NULL',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ledger_entries' AND COLUMN_NAME = 'party_statement_line_id') = 0,
  'ALTER TABLE `ledger_entries` ADD `party_statement_line_id` bigint unsigned NULL AFTER `bank_statement_line_id`, ADD CONSTRAINT `ledger_entries_party_statement_line_id_foreign` FOREIGN KEY (`party_statement_line_id`) REFERENCES `bank_statement_lines` (`id`) ON DELETE SET NULL',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

ALTER TABLE `ledger_entries`
  ADD COLUMN IF NOT EXISTS `bank_comment` varchar(1000) NULL DEFAULT NULL AFTER `amount`,
  MODIFY `sender_person_id` bigint unsigned NULL,
  MODIFY `receiver_person_id` bigint unsigned NULL;

CREATE INDEX IF NOT EXISTS `ledger_entries_person_bank_account_id_entry_date_index`
  ON `ledger_entries` (`person_bank_account_id`, `entry_date`);
CREATE INDEX IF NOT EXISTS `ledger_entries_party_bank_account_id_entry_date_index`
  ON `ledger_entries` (`party_bank_account_id`, `entry_date`);

ALTER TABLE `bank_statements`
  ADD COLUMN IF NOT EXISTS `duplicate_count` int unsigned NOT NULL DEFAULT '0' AFTER `line_count`;

-- Existing entries: only those without a voucher yet, so running this again changes nothing.
UPDATE `ledger_entries`
SET `party_bank_account_id` = `person_bank_account_id`, `person_bank_account_id` = NULL
WHERE `ledger_voucher_id` IS NULL;

INSERT INTO `ledger_vouchers` (`id`, `entry_date`, `direction`, `created_by`, `status`, `version`, `created_at`, `updated_at`, `deleted_at`)
SELECT `id`, `entry_date`, CASE WHEN `entry_type` = 'debit' THEN 'received' ELSE 'paid' END, `created_by`, `status`, 1, `created_at`, `updated_at`, `deleted_at`
FROM `ledger_entries`
WHERE `ledger_voucher_id` IS NULL;

UPDATE `ledger_entries` SET `ledger_voucher_id` = `id` WHERE `ledger_voucher_id` IS NULL;

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_08_133155_create_ledger_vouchers_and_link_ledger_entries_to_bank_statements', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_08_133155_create_ledger_vouchers_and_link_ledger_entries_to_bank_statements');
