-- CargoCore ERP migration: 2026_12_12_220156_create_pending_changes_table
-- Changes waiting for authorization. A user without "Can Input Authorized" on a form doesn't change anything when
-- they save: the save is checked, then held here until an authorizer approves or rejects it. The audit history
-- records who authorized each change.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

CREATE TABLE IF NOT EXISTS `pending_changes` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `module` varchar(60) NOT NULL,
  `modules` json NOT NULL,
  `action` varchar(30) NOT NULL,
  `entity` varchar(60) NULL,
  `record_id` bigint unsigned NULL,
  `record_label` varchar(255) NULL,
  `method` varchar(10) NOT NULL,
  `path` varchar(255) NOT NULL,
  `payload` longtext NOT NULL,
  `files` json NULL,
  `summary` json NOT NULL,
  `inputter_id` bigint unsigned NOT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'pending',
  `authorizer_id` bigint unsigned NULL,
  `decision_note` text NULL,
  `decided_at` timestamp NULL,
  `ip_address` varchar(45) NULL,
  `created_at` timestamp NULL,
  `updated_at` timestamp NULL,
  KEY `pending_changes_status_module_index` (`status`, `module`),
  KEY `pending_changes_entity_record_id_index` (`entity`, `record_id`),
  KEY `pending_changes_inputter_id_status_index` (`inputter_id`, `status`),
  CONSTRAINT `pending_changes_inputter_id_foreign` FOREIGN KEY (`inputter_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `pending_changes_authorizer_id_foreign` FOREIGN KEY (`authorizer_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE 'utf8mb4_unicode_ci';

ALTER TABLE `audit_events`
  ADD COLUMN IF NOT EXISTS `pending_change_id` bigint unsigned NULL AFTER `reverted_from_id`,
  ADD COLUMN IF NOT EXISTS `authorized_by` bigint unsigned NULL AFTER `pending_change_id`;

SET @has_pending_change_fk := (
  SELECT COUNT(*) FROM `information_schema`.`TABLE_CONSTRAINTS`
  WHERE `CONSTRAINT_SCHEMA` = DATABASE()
    AND `TABLE_NAME` = 'audit_events'
    AND `CONSTRAINT_NAME` = 'audit_events_pending_change_id_foreign'
);
SET @add_pending_change_fk := IF(@has_pending_change_fk = 0,
  'ALTER TABLE `audit_events` ADD CONSTRAINT `audit_events_pending_change_id_foreign` FOREIGN KEY (`pending_change_id`) REFERENCES `pending_changes` (`id`) ON DELETE SET NULL',
  'SELECT 1');
PREPARE add_pending_change_fk FROM @add_pending_change_fk;
EXECUTE add_pending_change_fk;
DEALLOCATE PREPARE add_pending_change_fk;

SET @has_authorized_by_fk := (
  SELECT COUNT(*) FROM `information_schema`.`TABLE_CONSTRAINTS`
  WHERE `CONSTRAINT_SCHEMA` = DATABASE()
    AND `TABLE_NAME` = 'audit_events'
    AND `CONSTRAINT_NAME` = 'audit_events_authorized_by_foreign'
);
SET @add_authorized_by_fk := IF(@has_authorized_by_fk = 0,
  'ALTER TABLE `audit_events` ADD CONSTRAINT `audit_events_authorized_by_foreign` FOREIGN KEY (`authorized_by`) REFERENCES `users` (`id`) ON DELETE SET NULL',
  'SELECT 1');
PREPARE add_authorized_by_fk FROM @add_authorized_by_fk;
EXECUTE add_authorized_by_fk;
DEALLOCATE PREPARE add_authorized_by_fk;

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_12_220156_create_pending_changes_table', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_12_220156_create_pending_changes_table');
