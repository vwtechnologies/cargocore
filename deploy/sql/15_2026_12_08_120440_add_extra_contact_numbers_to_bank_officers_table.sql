-- CargoCore ERP migration: 2026_12_08_120440_add_extra_contact_numbers_to_bank_officers_table
-- Gives each bank officer two more optional contact numbers, so several phone numbers can be stored without
-- using the email field.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

ALTER TABLE `bank_officers`
  ADD COLUMN IF NOT EXISTS `contact_number_2` varchar(50) NULL DEFAULT NULL AFTER `contact_number`,
  ADD COLUMN IF NOT EXISTS `contact_number_3` varchar(50) NULL DEFAULT NULL AFTER `contact_number_2`;

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_08_120440_add_extra_contact_numbers_to_bank_officers_table', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_08_120440_add_extra_contact_numbers_to_bank_officers_table');
