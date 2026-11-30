-- CargoCore ERP migration: 2026_11_30_084435_create_bank_statements_tables
-- Adds imported bank statements (one per uploaded CSV / PDF file) and their transaction rows,
-- plus the bank-statements.view / .create / .delete permissions, granted to the Admin role.
-- Super Admin has every permission automatically.
-- Uploaded files are kept in storage/app/private/bank-statements; that folder must be writable.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

CREATE TABLE IF NOT EXISTS `bank_statements` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `person_bank_account_id` bigint unsigned NOT NULL,
  `period_from` date NOT NULL,
  `period_to` date NOT NULL,
  `categories` json NOT NULL,
  `original_name` varchar(255) NOT NULL,
  `path` varchar(255) NOT NULL,
  `mime_type` varchar(100) NOT NULL,
  `size` bigint unsigned NOT NULL,
  `sha256` varchar(64) NOT NULL,
  `line_count` int unsigned NOT NULL DEFAULT '0',
  `total_debit` decimal(19,2) NOT NULL DEFAULT '0.00',
  `total_credit` decimal(19,2) NOT NULL DEFAULT '0.00',
  `opening_balance` decimal(19,2) NULL,
  `closing_balance` decimal(19,2) NULL,
  `column_mapping` json NULL,
  `notes` varchar(1000) NULL,
  `imported_by` bigint unsigned NULL,
  `status` tinyint(1) NOT NULL DEFAULT '1',
  `version` int unsigned NOT NULL DEFAULT '1',
  `created_at` timestamp NULL,
  `updated_at` timestamp NULL,
  `deleted_at` timestamp NULL,
  KEY `bank_statements_imported_by_foreign` (`imported_by`),
  KEY `bank_statements_person_bank_account_id_period_from_index` (`person_bank_account_id`, `period_from`),
  KEY `bank_statements_person_bank_account_id_sha256_index` (`person_bank_account_id`, `sha256`),
  KEY `bank_statements_status_index` (`status`),
  CONSTRAINT `bank_statements_imported_by_foreign` FOREIGN KEY (`imported_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `bank_statements_person_bank_account_id_foreign` FOREIGN KEY (`person_bank_account_id`) REFERENCES `person_bank_accounts` (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE 'utf8mb4_unicode_ci';

CREATE TABLE IF NOT EXISTS `bank_statement_lines` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `bank_statement_id` bigint unsigned NOT NULL,
  `line_number` int unsigned NOT NULL,
  `transaction_date` date NOT NULL,
  `value_date` date NULL,
  `description` varchar(1000) NOT NULL,
  `reference` varchar(100) NULL,
  `debit` decimal(19,2) NULL,
  `credit` decimal(19,2) NULL,
  `balance` decimal(19,2) NULL,
  KEY `bank_statement_lines_bank_statement_id_line_number_index` (`bank_statement_id`, `line_number`),
  KEY `bank_statement_lines_transaction_date_index` (`transaction_date`),
  CONSTRAINT `bank_statement_lines_bank_statement_id_foreign` FOREIGN KEY (`bank_statement_id`) REFERENCES `bank_statements` (`id`) ON DELETE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE 'utf8mb4_unicode_ci';

INSERT IGNORE INTO `permissions` (`name`) VALUES ('bank-statements.view'), ('bank-statements.create'), ('bank-statements.delete');

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT `permissions`.`id`, `roles`.`id`
FROM `permissions` CROSS JOIN `roles`
WHERE `roles`.`name` = 'Admin'
  AND `permissions`.`name` IN ('bank-statements.view', 'bank-statements.create', 'bank-statements.delete');

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_11_30_084435_create_bank_statements_tables', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_11_30_084435_create_bank_statements_tables');
