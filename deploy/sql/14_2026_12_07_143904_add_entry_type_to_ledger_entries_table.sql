-- CargoCore ERP migration: 2026_12_07_143904_add_entry_type_to_ledger_entries_table
-- Records whether each ledger entry was received (credit) or sent (debit). Entries that already exist were all
-- received money, so they become credits.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

ALTER TABLE `ledger_entries`
  ADD COLUMN IF NOT EXISTS `entry_type` varchar(10) NOT NULL DEFAULT 'credit' AFTER `entry_date`;

CREATE INDEX IF NOT EXISTS `ledger_entries_person_classification_id_entry_type_index`
  ON `ledger_entries` (`person_classification_id`, `entry_type`);

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_07_143904_add_entry_type_to_ledger_entries_table', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_07_143904_add_entry_type_to_ledger_entries_table');
