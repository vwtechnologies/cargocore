-- CargoCore ERP migration: 2026_12_17_100049_add_transfer_entry_id_to_ledger_entries_table
-- A transfer between two bank accounts of the same holder posts two rows to the holder's khata (paid out of one
-- account, received into the other). The received row points at the paid-out row so the two stay together.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

ALTER TABLE `ledger_entries`
  ADD COLUMN IF NOT EXISTS `transfer_entry_id` bigint unsigned NULL AFTER `ledger_voucher_id`;

SET @has_transfer_entry_fk := (
  SELECT COUNT(*) FROM `information_schema`.`TABLE_CONSTRAINTS`
  WHERE `CONSTRAINT_SCHEMA` = DATABASE()
    AND `TABLE_NAME` = 'ledger_entries'
    AND `CONSTRAINT_NAME` = 'ledger_entries_transfer_entry_id_foreign'
);
SET @add_transfer_entry_fk := IF(@has_transfer_entry_fk = 0,
  'ALTER TABLE `ledger_entries` ADD CONSTRAINT `ledger_entries_transfer_entry_id_foreign` FOREIGN KEY (`transfer_entry_id`) REFERENCES `ledger_entries` (`id`) ON DELETE SET NULL',
  'SELECT 1');
PREPARE add_transfer_entry_fk FROM @add_transfer_entry_fk;
EXECUTE add_transfer_entry_fk;
DEALLOCATE PREPARE add_transfer_entry_fk;

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_17_100049_add_transfer_entry_id_to_ledger_entries_table', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_17_100049_add_transfer_entry_id_to_ledger_entries_table');
