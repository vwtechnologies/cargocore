-- CargoCore ERP migration: 2026_12_02_080359_create_person_links_table
-- Lets a person be linked to other existing parties, so the person shows as "Nasir (Bilal, Ijaz)".
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

CREATE TABLE IF NOT EXISTS `person_links` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `person_id` bigint unsigned NOT NULL,
  `linked_person_id` bigint unsigned NOT NULL,
  `created_at` timestamp NULL,
  `updated_at` timestamp NULL,
  UNIQUE KEY `person_links_person_id_linked_person_id_unique` (`person_id`, `linked_person_id`),
  KEY `person_links_linked_person_id_foreign` (`linked_person_id`),
  CONSTRAINT `person_links_person_id_foreign` FOREIGN KEY (`person_id`) REFERENCES `people` (`id`) ON DELETE CASCADE,
  CONSTRAINT `person_links_linked_person_id_foreign` FOREIGN KEY (`linked_person_id`) REFERENCES `people` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE 'utf8mb4_unicode_ci';

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_02_080359_create_person_links_table', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_02_080359_create_person_links_table');
