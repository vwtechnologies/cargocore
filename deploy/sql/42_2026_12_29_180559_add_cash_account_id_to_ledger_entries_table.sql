-- CargoCore ERP migration: 2026_12_29_180559_add_cash_account_id_to_ledger_entries_table
-- The cash account a cash payment on a party's khata went into or came out of. Cash payments saved before this have
-- none, and don't count in any cash balance until one is picked.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ledger_entries' AND COLUMN_NAME = 'cash_account_id') = 0,
  'ALTER TABLE `ledger_entries` ADD `cash_account_id` bigint(20) unsigned NULL AFTER `party_bank_account_id`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ledger_entries' AND CONSTRAINT_NAME = 'ledger_entries_cash_account_id_foreign') = 0,
  'ALTER TABLE `ledger_entries` ADD CONSTRAINT `ledger_entries_cash_account_id_foreign` FOREIGN KEY (`cash_account_id`) REFERENCES `cash_accounts` (`id`)',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_29_180559_add_cash_account_id_to_ledger_entries_table', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_29_180559_add_cash_account_id_to_ledger_entries_table');
