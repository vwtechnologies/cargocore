-- CargoCore ERP migration: 2026_12_29_180554_create_cash_accounts_expense_categories_and_cash_entries_tables
-- Cash in Hand, kept apart from the banks: cash accounts (such as "Pindi Cash", one company and one currency each),
-- expense categories with a starting list, and cash entries (office expenses, amanat, bank withdrawals and deposits,
-- transfers). Roles that can work with ledgers get the same rights on cash, and the Admin role gets every cash right.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

CREATE TABLE IF NOT EXISTS `cash_accounts` (
 `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
 `code` varchar(50) DEFAULT NULL,
 `name` varchar(255) NOT NULL,
 `company_id` bigint(20) unsigned NOT NULL,
 `city_id` bigint(20) unsigned DEFAULT NULL,
 `currency` varchar(10) NOT NULL DEFAULT 'PKR',
 `opening_balance` decimal(19,2) NOT NULL DEFAULT 0.00,
 `notes` text DEFAULT NULL,
 `display_sequence` int(10) unsigned NOT NULL DEFAULT 0,
 `status` tinyint(1) NOT NULL DEFAULT 1,
 `version` int(10) unsigned NOT NULL DEFAULT 1,
 `created_at` timestamp NULL DEFAULT NULL,
 `updated_at` timestamp NULL DEFAULT NULL,
 `deleted_at` timestamp NULL DEFAULT NULL,
 PRIMARY KEY (`id`),
 UNIQUE KEY `cash_accounts_code_unique` (`code`),
 KEY `cash_accounts_company_id_foreign` (`company_id`),
 KEY `cash_accounts_city_id_foreign` (`city_id`),
 KEY `cash_accounts_name_index` (`name`),
 KEY `cash_accounts_display_sequence_index` (`display_sequence`),
 KEY `cash_accounts_status_index` (`status`),
 CONSTRAINT `cash_accounts_city_id_foreign` FOREIGN KEY (`city_id`) REFERENCES `cities` (`id`),
 CONSTRAINT `cash_accounts_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `expense_categories` (
 `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
 `code` varchar(50) DEFAULT NULL,
 `name` varchar(255) NOT NULL,
 `status` tinyint(1) NOT NULL DEFAULT 1,
 `version` int(10) unsigned NOT NULL DEFAULT 1,
 `created_at` timestamp NULL DEFAULT NULL,
 `updated_at` timestamp NULL DEFAULT NULL,
 `deleted_at` timestamp NULL DEFAULT NULL,
 PRIMARY KEY (`id`),
 UNIQUE KEY `expense_categories_name_unique` (`name`),
 UNIQUE KEY `expense_categories_code_unique` (`code`),
 KEY `expense_categories_status_index` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `cash_entries` (
 `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
 `code` varchar(50) DEFAULT NULL,
 `entry_date` date NOT NULL,
 `type` varchar(40) NOT NULL,
 `cash_account_id` bigint(20) unsigned NOT NULL,
 `to_cash_account_id` bigint(20) unsigned DEFAULT NULL,
 `person_id` bigint(20) unsigned DEFAULT NULL,
 `person_bank_account_id` bigint(20) unsigned DEFAULT NULL,
 `expense_category_id` bigint(20) unsigned DEFAULT NULL,
 `amount` decimal(19,2) NOT NULL,
 `to_amount` decimal(19,2) DEFAULT NULL,
 `notes` text DEFAULT NULL,
 `created_by` bigint(20) unsigned DEFAULT NULL,
 `updated_by` bigint(20) unsigned DEFAULT NULL,
 `status` tinyint(1) NOT NULL DEFAULT 1,
 `version` int(10) unsigned NOT NULL DEFAULT 1,
 `created_at` timestamp NULL DEFAULT NULL,
 `updated_at` timestamp NULL DEFAULT NULL,
 `deleted_at` timestamp NULL DEFAULT NULL,
 PRIMARY KEY (`id`),
 UNIQUE KEY `cash_entries_code_unique` (`code`),
 KEY `cash_entries_cash_account_id_foreign` (`cash_account_id`),
 KEY `cash_entries_to_cash_account_id_foreign` (`to_cash_account_id`),
 KEY `cash_entries_person_id_foreign` (`person_id`),
 KEY `cash_entries_person_bank_account_id_foreign` (`person_bank_account_id`),
 KEY `cash_entries_expense_category_id_foreign` (`expense_category_id`),
 KEY `cash_entries_created_by_foreign` (`created_by`),
 KEY `cash_entries_updated_by_foreign` (`updated_by`),
 KEY `cash_entries_entry_date_index` (`entry_date`),
 KEY `cash_entries_type_index` (`type`),
 CONSTRAINT `cash_entries_cash_account_id_foreign` FOREIGN KEY (`cash_account_id`) REFERENCES `cash_accounts` (`id`),
 CONSTRAINT `cash_entries_created_by_foreign` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
 CONSTRAINT `cash_entries_expense_category_id_foreign` FOREIGN KEY (`expense_category_id`) REFERENCES `expense_categories` (`id`),
 CONSTRAINT `cash_entries_person_bank_account_id_foreign` FOREIGN KEY (`person_bank_account_id`) REFERENCES `person_bank_accounts` (`id`),
 CONSTRAINT `cash_entries_person_id_foreign` FOREIGN KEY (`person_id`) REFERENCES `people` (`id`),
 CONSTRAINT `cash_entries_to_cash_account_id_foreign` FOREIGN KEY (`to_cash_account_id`) REFERENCES `cash_accounts` (`id`),
 CONSTRAINT `cash_entries_updated_by_foreign` FOREIGN KEY (`updated_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- The starting categories are added only the first time, so ones renamed or deleted later don't come back.
INSERT IGNORE INTO `expense_categories` (`name`, `created_at`, `updated_at`)
SELECT `starter`.`name`, NOW(), NOW()
FROM (
  SELECT 1 AS `position`, 'Petrol / Fuel' AS `name` UNION ALL
  SELECT 2 AS `position`, 'Food' AS `name` UNION ALL
  SELECT 3 AS `position`, 'Travel' AS `name` UNION ALL
  SELECT 4 AS `position`, 'Office Expense' AS `name` UNION ALL
  SELECT 5 AS `position`, 'Utility Bills' AS `name` UNION ALL
  SELECT 6 AS `position`, 'Repair & Maintenance' AS `name` UNION ALL
  SELECT 7 AS `position`, 'Salary / Wages' AS `name` UNION ALL
  SELECT 8 AS `position`, 'Clearing / Port Charges' AS `name` UNION ALL
  SELECT 9 AS `position`, 'Other' AS `name`
) AS `starter`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_29_180554_create_cash_accounts_expense_categories_and_cash_entries_tables')
ORDER BY `starter`.`position`;

UPDATE `expense_categories` SET `code` = CONCAT('EXC-', LPAD(`id`, 6, '0')) WHERE `code` IS NULL;

INSERT IGNORE INTO `permissions` (`name`) VALUES
  ('cash-accounts.view'),
  ('cash-accounts.create'),
  ('cash-accounts.update'),
  ('cash-accounts.delete'),
  ('cash-accounts.authorize_self'),
  ('cash-accounts.input_authorized'),
  ('cash-accounts.authorize_others'),
  ('cash-entries.view'),
  ('cash-entries.create'),
  ('cash-entries.update'),
  ('cash-entries.delete'),
  ('cash-entries.authorize_self'),
  ('cash-entries.input_authorized'),
  ('cash-entries.authorize_others');

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'ledgers.view'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'cash-accounts.view';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'ledgers.create'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'cash-accounts.create';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'ledgers.update'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'cash-accounts.update';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'ledgers.delete'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'cash-accounts.delete';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'ledgers.authorize_self'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'cash-accounts.authorize_self';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'ledgers.input_authorized'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'cash-accounts.input_authorized';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'ledgers.authorize_others'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'cash-accounts.authorize_others';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'ledgers.view'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'cash-entries.view';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'ledgers.create'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'cash-entries.create';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'ledgers.update'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'cash-entries.update';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'ledgers.delete'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'cash-entries.delete';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'ledgers.authorize_self'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'cash-entries.authorize_self';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'ledgers.input_authorized'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'cash-entries.input_authorized';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'ledgers.authorize_others'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'cash-entries.authorize_others';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT `permissions`.`id`, `roles`.`id`
FROM `permissions`
JOIN `roles` ON `roles`.`name` = 'Admin'
WHERE `permissions`.`name` LIKE 'cash-accounts.%' OR `permissions`.`name` LIKE 'cash-entries.%';

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_29_180554_create_cash_accounts_expense_categories_and_cash_entries_tables', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_29_180554_create_cash_accounts_expense_categories_and_cash_entries_tables');
