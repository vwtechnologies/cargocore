-- CargoCore ERP migration: 2026_12_31_144337_add_presentations_to_cheques_table
-- Cheques: keeps every time a received cheque was taken to the bank, and whether it was deposited or why it was refused.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

ALTER TABLE `cheques`
  ADD COLUMN IF NOT EXISTS `presentations` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL DEFAULT NULL CHECK (json_valid(`presentations`)) AFTER `split`;

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_31_144337_add_presentations_to_cheques_table', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_31_144337_add_presentations_to_cheques_table');
