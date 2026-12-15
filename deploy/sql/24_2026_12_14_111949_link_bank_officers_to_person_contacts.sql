-- CargoCore ERP migration: 2026_12_14_111949_link_bank_officers_to_person_contacts
-- Keeps each bank officer's numbers and email in the person's Contacts (Personal Info) as well.
-- Adds a third number to person contacts, links each officer row to its contact, and copies existing
-- officers' numbers and email into a contact named after their bank and branch.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

ALTER TABLE `person_contacts`
  ADD COLUMN IF NOT EXISTS `other_number` varchar(50) NULL AFTER `mobile`;

ALTER TABLE `bank_officers`
  ADD COLUMN IF NOT EXISTS `person_contact_id` bigint unsigned NULL AFTER `person_id`;

SET @has_officer_contact_fk := (
  SELECT COUNT(*) FROM `information_schema`.`TABLE_CONSTRAINTS`
  WHERE `CONSTRAINT_SCHEMA` = DATABASE()
    AND `TABLE_NAME` = 'bank_officers'
    AND `CONSTRAINT_NAME` = 'bank_officers_person_contact_id_foreign'
);
SET @add_officer_contact_fk := IF(@has_officer_contact_fk = 0,
  'ALTER TABLE `bank_officers` ADD CONSTRAINT `bank_officers_person_contact_id_foreign` FOREIGN KEY (`person_contact_id`) REFERENCES `person_contacts` (`id`) ON DELETE SET NULL',
  'SELECT 1');
PREPARE add_officer_contact_fk FROM @add_officer_contact_fk;
EXECUTE add_officer_contact_fk;
DEALLOCATE PREPARE add_officer_contact_fk;

ALTER TABLE `person_contacts`
  ADD COLUMN IF NOT EXISTS `backfill_officer_id` bigint unsigned NULL;

INSERT INTO `person_contacts` (`person_id`, `label`, `phone`, `mobile`, `other_number`, `email`, `status`, `version`, `created_at`, `updated_at`, `backfill_officer_id`)
SELECT o.`person_id`, LEFT(CONCAT(b.`name`, ' - ', COALESCE(br.`name`, 'Bank-wide')), 80), NULLIF(o.`contact_number_2`, ''), NULLIF(o.`contact_number`, ''),
  NULLIF(o.`contact_number_3`, ''), NULLIF(o.`email`, ''), 1, 1, NOW(), NOW(), o.`id`
FROM `bank_officers` o
JOIN `banks` b ON b.`id` = o.`bank_id`
LEFT JOIN `bank_branches` br ON br.`id` = o.`bank_branch_id`
WHERE o.`deleted_at` IS NULL AND o.`person_contact_id` IS NULL
  AND COALESCE(NULLIF(o.`contact_number`, ''), NULLIF(o.`contact_number_2`, ''), NULLIF(o.`contact_number_3`, ''), NULLIF(o.`email`, '')) IS NOT NULL;

UPDATE `bank_officers` o
JOIN `person_contacts` c ON c.`backfill_officer_id` = o.`id`
SET o.`person_contact_id` = c.`id`;

ALTER TABLE `person_contacts`
  DROP COLUMN IF EXISTS `backfill_officer_id`;

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_14_111949_link_bank_officers_to_person_contacts', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_14_111949_link_bank_officers_to_person_contacts');
