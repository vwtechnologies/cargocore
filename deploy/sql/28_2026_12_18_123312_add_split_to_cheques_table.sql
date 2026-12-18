-- CargoCore ERP migration: 2026_12_18_123312_add_split_to_cheques_table
-- Lets one cheque be shared between several parties' khatas (the split lines are kept on the cheque), and makes the
-- khata of the person who handed the cheque over optional.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder (needs file 27).

ALTER TABLE `cheques`
  ADD COLUMN IF NOT EXISTS `split` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL DEFAULT NULL CHECK (json_valid(`split`)) AFTER `person_classification_id`,
  MODIFY `person_classification_id` bigint(20) unsigned NULL DEFAULT NULL;

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_18_123312_add_split_to_cheques_table', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_18_123312_add_split_to_cheques_table');
