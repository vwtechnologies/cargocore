-- CargoCore ERP migration: 2026_12_18_082642_create_cheques_table
-- Cheques the company receives from parties or issues to them. A cheque is only a record until it clears; clearing
-- posts it to the party's khata as a ledger entry. Roles that can work with ledgers get the same rights on cheques,
-- and the Admin role gets every cheque right.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

CREATE TABLE IF NOT EXISTS `cheques` (
 `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
 `code` varchar(30) DEFAULT NULL,
 `direction` varchar(20) NOT NULL,
 `country_id` bigint(20) unsigned NOT NULL,
 `bank_id` bigint(20) unsigned NOT NULL,
 `bank_branch_id` bigint(20) unsigned DEFAULT NULL,
 `person_bank_account_id` bigint(20) unsigned DEFAULT NULL,
 `account_title` varchar(255) DEFAULT NULL,
 `account_number` varchar(100) DEFAULT NULL,
 `cheque_number` varchar(50) NOT NULL,
 `amount` decimal(19,2) NOT NULL,
 `cheque_date` date NOT NULL,
 `crossing` varchar(20) NOT NULL DEFAULT 'Crossed',
 `clearing_type` varchar(20) DEFAULT NULL,
 `party_person_id` bigint(20) unsigned NOT NULL,
 `person_classification_id` bigint(20) unsigned NOT NULL,
 `received_on` date DEFAULT NULL,
 `deposit_account_id` bigint(20) unsigned DEFAULT NULL,
 `description` varchar(5000) DEFAULT NULL,
 `stage` varchar(20) NOT NULL DEFAULT 'in_hand',
 `stage_date` date DEFAULT NULL,
 `stage_note` varchar(1000) DEFAULT NULL,
 `deposited_on` date DEFAULT NULL,
 `cleared_on` date DEFAULT NULL,
 `ledger_voucher_id` bigint(20) unsigned DEFAULT NULL,
 `created_by` bigint(20) unsigned DEFAULT NULL,
 `status` tinyint(1) NOT NULL DEFAULT 1,
 `version` int(10) unsigned NOT NULL DEFAULT 1,
 `created_at` timestamp NULL DEFAULT NULL,
 `updated_at` timestamp NULL DEFAULT NULL,
 `deleted_at` timestamp NULL DEFAULT NULL,
 PRIMARY KEY (`id`),
 UNIQUE KEY `cheques_code_unique` (`code`),
 KEY `cheques_country_id_foreign` (`country_id`),
 KEY `cheques_bank_branch_id_foreign` (`bank_branch_id`),
 KEY `cheques_person_bank_account_id_foreign` (`person_bank_account_id`),
 KEY `cheques_person_classification_id_foreign` (`person_classification_id`),
 KEY `cheques_deposit_account_id_foreign` (`deposit_account_id`),
 KEY `cheques_ledger_voucher_id_foreign` (`ledger_voucher_id`),
 KEY `cheques_created_by_foreign` (`created_by`),
 KEY `cheques_bank_id_account_number_cheque_number_index` (`bank_id`,`account_number`,`cheque_number`),
 KEY `cheques_stage_cheque_date_index` (`stage`,`cheque_date`),
 KEY `cheques_party_person_id_cheque_date_index` (`party_person_id`,`cheque_date`),
 KEY `cheques_stage_index` (`stage`),
 KEY `cheques_status_index` (`status`),
 CONSTRAINT `cheques_bank_branch_id_foreign` FOREIGN KEY (`bank_branch_id`) REFERENCES `bank_branches` (`id`),
 CONSTRAINT `cheques_bank_id_foreign` FOREIGN KEY (`bank_id`) REFERENCES `banks` (`id`),
 CONSTRAINT `cheques_country_id_foreign` FOREIGN KEY (`country_id`) REFERENCES `countries` (`id`),
 CONSTRAINT `cheques_created_by_foreign` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
 CONSTRAINT `cheques_deposit_account_id_foreign` FOREIGN KEY (`deposit_account_id`) REFERENCES `person_bank_accounts` (`id`),
 CONSTRAINT `cheques_ledger_voucher_id_foreign` FOREIGN KEY (`ledger_voucher_id`) REFERENCES `ledger_vouchers` (`id`) ON DELETE SET NULL,
 CONSTRAINT `cheques_party_person_id_foreign` FOREIGN KEY (`party_person_id`) REFERENCES `people` (`id`),
 CONSTRAINT `cheques_person_bank_account_id_foreign` FOREIGN KEY (`person_bank_account_id`) REFERENCES `person_bank_accounts` (`id`),
 CONSTRAINT `cheques_person_classification_id_foreign` FOREIGN KEY (`person_classification_id`) REFERENCES `person_classifications` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `permissions` (`name`) VALUES
  ('cheques.view'),
  ('cheques.create'),
  ('cheques.update'),
  ('cheques.delete'),
  ('cheques.authorize_self'),
  ('cheques.input_authorized'),
  ('cheques.authorize_others');

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'ledgers.view'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'cheques.view';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'ledgers.create'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'cheques.create';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'ledgers.update'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'cheques.update';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'ledgers.delete'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'cheques.delete';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'ledgers.authorize_self'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'cheques.authorize_self';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'ledgers.input_authorized'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'cheques.input_authorized';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'ledgers.authorize_others'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'cheques.authorize_others';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT `permissions`.`id`, `roles`.`id`
FROM `permissions`
JOIN `roles` ON `roles`.`name` = 'Admin'
WHERE `permissions`.`name` LIKE 'cheques.%';

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_18_082642_create_cheques_table', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_18_082642_create_cheques_table');
