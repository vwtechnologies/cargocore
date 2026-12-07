-- CargoCore ERP migration: 2026_12_07_115753_create_ledger_entries_table
-- Adds ledger entries filled in on the ledger entry form: money a sender sent to a receiver, credited to the
-- receiver's business role in one company. Also adds the ledgers.create permission, granted to the Admin role.
-- Super Admin has every permission automatically.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

CREATE TABLE IF NOT EXISTS `ledger_entries` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `entry_date` date NOT NULL,
  `sender_person_id` bigint unsigned NOT NULL,
  `receiver_person_id` bigint unsigned NOT NULL,
  `company_id` bigint unsigned NOT NULL,
  `person_classification_id` bigint unsigned NOT NULL,
  `person_bank_account_id` bigint unsigned NULL,
  `payment_mode` varchar(20) NOT NULL,
  `amount` decimal(19,2) NOT NULL,
  `notes` varchar(1000) NULL,
  `created_by` bigint unsigned NULL,
  `status` tinyint(1) NOT NULL DEFAULT '1',
  `version` int unsigned NOT NULL DEFAULT '1',
  `created_at` timestamp NULL,
  `updated_at` timestamp NULL,
  `deleted_at` timestamp NULL,
  KEY `ledger_entries_receiver_person_id_company_id_entry_date_index` (`receiver_person_id`, `company_id`, `entry_date`),
  KEY `ledger_entries_person_classification_id_entry_date_index` (`person_classification_id`, `entry_date`),
  KEY `ledger_entries_status_index` (`status`),
  CONSTRAINT `ledger_entries_sender_person_id_foreign` FOREIGN KEY (`sender_person_id`) REFERENCES `people` (`id`),
  CONSTRAINT `ledger_entries_receiver_person_id_foreign` FOREIGN KEY (`receiver_person_id`) REFERENCES `people` (`id`),
  CONSTRAINT `ledger_entries_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`),
  CONSTRAINT `ledger_entries_person_classification_id_foreign` FOREIGN KEY (`person_classification_id`) REFERENCES `person_classifications` (`id`),
  CONSTRAINT `ledger_entries_person_bank_account_id_foreign` FOREIGN KEY (`person_bank_account_id`) REFERENCES `person_bank_accounts` (`id`),
  CONSTRAINT `ledger_entries_created_by_foreign` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) DEFAULT CHARACTER SET utf8mb4 COLLATE 'utf8mb4_unicode_ci';

INSERT IGNORE INTO `permissions` (`name`) VALUES ('ledgers.create');

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT `permissions`.`id`, `roles`.`id`
FROM `permissions` CROSS JOIN `roles`
WHERE `roles`.`name` = 'Admin'
  AND `permissions`.`name` IN ('ledgers.create');

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_07_115753_create_ledger_entries_table', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_07_115753_create_ledger_entries_table');
