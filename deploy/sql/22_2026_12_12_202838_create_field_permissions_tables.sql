-- CargoCore ERP migration: 2026_12_12_202838_create_field_permissions_tables
-- Field rules: a field can be read-only or hidden for a role, and a single user can be given a different rule than
-- their role. A field with no rule is editable.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

CREATE TABLE IF NOT EXISTS `role_field_permissions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `role_id` bigint unsigned NOT NULL,
  `entity` varchar(60) NOT NULL,
  `field` varchar(80) NOT NULL,
  `access` enum('read','hidden') NOT NULL,
  `created_at` timestamp NULL,
  `updated_at` timestamp NULL,
  UNIQUE KEY `role_field_permissions_role_id_entity_field_unique` (`role_id`, `entity`, `field`),
  CONSTRAINT `role_field_permissions_role_id_foreign` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`) ON DELETE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE 'utf8mb4_unicode_ci';

CREATE TABLE IF NOT EXISTS `user_field_permissions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `user_id` bigint unsigned NOT NULL,
  `entity` varchar(60) NOT NULL,
  `field` varchar(80) NOT NULL,
  `access` enum('edit','read','hidden') NOT NULL,
  `created_at` timestamp NULL,
  `updated_at` timestamp NULL,
  UNIQUE KEY `user_field_permissions_user_id_entity_field_unique` (`user_id`, `entity`, `field`),
  CONSTRAINT `user_field_permissions_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE 'utf8mb4_unicode_ci';

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_12_202838_create_field_permissions_tables', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_12_202838_create_field_permissions_tables');
