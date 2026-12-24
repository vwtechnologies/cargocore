-- CargoCore ERP migration: 2026_12_24_132241_rename_same_bank_cheques_to_online
-- The "Same bank" clearing type is now called "Online": the money moves the same day because the cheque's bank is
-- also the bank of one of our accounts. Cheques already renamed are left alone.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

UPDATE `cheques`
SET `clearing_type` = 'Online'
WHERE `clearing_type` = 'Same bank';

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_24_132241_rename_same_bank_cheques_to_online', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_24_132241_rename_same_bank_cheques_to_online');
