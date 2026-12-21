-- CargoCore ERP migration: 2026_12_21_142041_add_display_sequence_to_master_records
-- Display Sequence: each master record, Person Info tab row, bank account and cheque gets a position that users can
-- set, and lists follow it. Records inside a parent (a company's contacts, a country's cities, a bank's branches and
-- officers, an item's sub-items, a person's contacts, markas and company associations, an association's business
-- roles) are numbered within that parent. Existing rows are numbered in their current (id) order, so nothing moves
-- until a user changes it. IDs do not change.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

ALTER TABLE `companies` ADD COLUMN IF NOT EXISTS `display_sequence` int(10) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `companies` ADD INDEX IF NOT EXISTS `companies_display_sequence_index` (`display_sequence`);
UPDATE `companies` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER (ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `companies`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0;

ALTER TABLE `company_contacts` ADD COLUMN IF NOT EXISTS `display_sequence` int(10) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `company_contacts` ADD INDEX IF NOT EXISTS `company_contacts_display_sequence_index` (`display_sequence`);
UPDATE `company_contacts` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER (PARTITION BY `company_id` ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `company_contacts`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0;

ALTER TABLE `company_emails` ADD COLUMN IF NOT EXISTS `display_sequence` int(10) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `company_emails` ADD INDEX IF NOT EXISTS `company_emails_display_sequence_index` (`display_sequence`);
UPDATE `company_emails` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER (PARTITION BY `company_id` ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `company_emails`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0;

ALTER TABLE `company_addresses` ADD COLUMN IF NOT EXISTS `display_sequence` int(10) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `company_addresses` ADD INDEX IF NOT EXISTS `company_addresses_display_sequence_index` (`display_sequence`);
UPDATE `company_addresses` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER (PARTITION BY `company_id` ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `company_addresses`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0;

ALTER TABLE `company_owners` ADD COLUMN IF NOT EXISTS `display_sequence` int(10) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `company_owners` ADD INDEX IF NOT EXISTS `company_owners_display_sequence_index` (`display_sequence`);
UPDATE `company_owners` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER (PARTITION BY `company_id` ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `company_owners`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0;

ALTER TABLE `sub_companies` ADD COLUMN IF NOT EXISTS `display_sequence` int(10) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `sub_companies` ADD INDEX IF NOT EXISTS `sub_companies_display_sequence_index` (`display_sequence`);
UPDATE `sub_companies` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER (PARTITION BY `company_id` ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `sub_companies`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0;

ALTER TABLE `cities` ADD COLUMN IF NOT EXISTS `display_sequence` int(10) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `cities` ADD INDEX IF NOT EXISTS `cities_display_sequence_index` (`display_sequence`);
UPDATE `cities` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER (PARTITION BY `country_id` ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `cities`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0;

ALTER TABLE `banks` ADD COLUMN IF NOT EXISTS `display_sequence` int(10) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `banks` ADD INDEX IF NOT EXISTS `banks_display_sequence_index` (`display_sequence`);
UPDATE `banks` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER (ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `banks`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0;

ALTER TABLE `bank_branches` ADD COLUMN IF NOT EXISTS `display_sequence` int(10) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `bank_branches` ADD INDEX IF NOT EXISTS `bank_branches_display_sequence_index` (`display_sequence`);
UPDATE `bank_branches` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER (PARTITION BY `bank_id` ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `bank_branches`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0;

ALTER TABLE `bank_branch_contacts` ADD COLUMN IF NOT EXISTS `display_sequence` int(10) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `bank_branch_contacts` ADD INDEX IF NOT EXISTS `bank_branch_contacts_display_sequence_index` (`display_sequence`);
UPDATE `bank_branch_contacts` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER (PARTITION BY `bank_branch_id` ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `bank_branch_contacts`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0;

ALTER TABLE `bank_officers` ADD COLUMN IF NOT EXISTS `display_sequence` int(10) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `bank_officers` ADD INDEX IF NOT EXISTS `bank_officers_display_sequence_index` (`display_sequence`);
UPDATE `bank_officers` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER (PARTITION BY `bank_id` ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `bank_officers`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0;

ALTER TABLE `employee_types` ADD COLUMN IF NOT EXISTS `display_sequence` int(10) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `employee_types` ADD INDEX IF NOT EXISTS `employee_types_display_sequence_index` (`display_sequence`);
UPDATE `employee_types` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER (ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `employee_types`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0;

ALTER TABLE `business_types` ADD COLUMN IF NOT EXISTS `display_sequence` int(10) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `business_types` ADD INDEX IF NOT EXISTS `business_types_display_sequence_index` (`display_sequence`);
UPDATE `business_types` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER (ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `business_types`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0;

ALTER TABLE `markas` ADD COLUMN IF NOT EXISTS `display_sequence` int(10) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `markas` ADD INDEX IF NOT EXISTS `markas_display_sequence_index` (`display_sequence`);
UPDATE `markas` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER (ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `markas`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0;

ALTER TABLE `items` ADD COLUMN IF NOT EXISTS `display_sequence` int(10) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `items` ADD INDEX IF NOT EXISTS `items_display_sequence_index` (`display_sequence`);
UPDATE `items` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER (ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `items`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0;

ALTER TABLE `sub_items` ADD COLUMN IF NOT EXISTS `display_sequence` int(10) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `sub_items` ADD INDEX IF NOT EXISTS `sub_items_display_sequence_index` (`display_sequence`);
UPDATE `sub_items` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER (PARTITION BY `item_id` ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `sub_items`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0;

ALTER TABLE `godowns` ADD COLUMN IF NOT EXISTS `display_sequence` int(10) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `godowns` ADD INDEX IF NOT EXISTS `godowns_display_sequence_index` (`display_sequence`);
UPDATE `godowns` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER (ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `godowns`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0;

ALTER TABLE `ports` ADD COLUMN IF NOT EXISTS `display_sequence` int(10) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `ports` ADD INDEX IF NOT EXISTS `ports_display_sequence_index` (`display_sequence`);
UPDATE `ports` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER (ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `ports`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0;

ALTER TABLE `people` ADD COLUMN IF NOT EXISTS `display_sequence` int(10) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `people` ADD INDEX IF NOT EXISTS `people_display_sequence_index` (`display_sequence`);
UPDATE `people` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER (ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `people`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0;

ALTER TABLE `person_contacts` ADD COLUMN IF NOT EXISTS `display_sequence` int(10) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `person_contacts` ADD INDEX IF NOT EXISTS `person_contacts_display_sequence_index` (`display_sequence`);
UPDATE `person_contacts` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER (PARTITION BY `person_id` ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `person_contacts`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0;

ALTER TABLE `person_markas` ADD COLUMN IF NOT EXISTS `display_sequence` int(10) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `person_markas` ADD INDEX IF NOT EXISTS `person_markas_display_sequence_index` (`display_sequence`);
UPDATE `person_markas` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER (PARTITION BY `person_id` ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `person_markas`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0;

ALTER TABLE `person_bank_accounts` ADD COLUMN IF NOT EXISTS `display_sequence` int(10) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `person_bank_accounts` ADD INDEX IF NOT EXISTS `person_bank_accounts_display_sequence_index` (`display_sequence`);
UPDATE `person_bank_accounts` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER (ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `person_bank_accounts`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0;

ALTER TABLE `person_companies` ADD COLUMN IF NOT EXISTS `display_sequence` int(10) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `person_companies` ADD INDEX IF NOT EXISTS `person_companies_display_sequence_index` (`display_sequence`);
UPDATE `person_companies` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER (PARTITION BY `person_id` ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `person_companies`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0;

ALTER TABLE `person_classifications` ADD COLUMN IF NOT EXISTS `display_sequence` int(10) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `person_classifications` ADD INDEX IF NOT EXISTS `person_classifications_display_sequence_index` (`display_sequence`);
UPDATE `person_classifications` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER (PARTITION BY `person_company_id` ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `person_classifications`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0;

ALTER TABLE `cheques` ADD COLUMN IF NOT EXISTS `display_sequence` int(10) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `cheques` ADD INDEX IF NOT EXISTS `cheques_display_sequence_index` (`display_sequence`);
UPDATE `cheques` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER (ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `cheques`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0;

INSERT IGNORE INTO `record_locks` (`name`) VALUES ('display_order');

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_21_142041_add_display_sequence_to_master_records', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_21_142041_add_display_sequence_to_master_records');
