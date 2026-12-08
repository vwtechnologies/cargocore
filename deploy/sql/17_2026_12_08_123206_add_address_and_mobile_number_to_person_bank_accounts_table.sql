-- CargoCore ERP migration: 2026_12_08_123206_add_address_and_mobile_number_to_person_bank_accounts_table
-- Adds the address and mobile number registered with the bank to each bank account. These can differ from the
-- owner's other contact details, so they are stored on the account itself.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

ALTER TABLE `person_bank_accounts`
  ADD COLUMN IF NOT EXISTS `address` text NULL DEFAULT NULL AFTER `authorized_signatory_cnic`,
  ADD COLUMN IF NOT EXISTS `mobile_number` varchar(50) NULL DEFAULT NULL AFTER `address`;

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_08_123206_add_address_and_mobile_number_to_person_bank_accounts_table', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_08_123206_add_address_and_mobile_number_to_person_bank_accounts_table');
