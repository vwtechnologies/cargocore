-- CargoCore ERP migration: 2026_12_18_141647_create_ports_table
-- Ports: a border, sea or air port between two countries, in a city of the first country, with the godown closest
-- to it and the ways goods come through it (by land, air or sea). Roles that can work with godowns get the same
-- rights on ports, and the Admin role gets every port right.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

CREATE TABLE IF NOT EXISTS `ports` (
 `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
 `code` varchar(50) DEFAULT NULL,
 `name` varchar(255) NOT NULL,
 `country_id` bigint(20) unsigned NOT NULL,
 `other_country_id` bigint(20) unsigned NOT NULL,
 `city_id` bigint(20) unsigned NOT NULL,
 `godown_id` bigint(20) unsigned DEFAULT NULL,
 `transport_modes` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL CHECK (json_valid(`transport_modes`)),
 `status` tinyint(1) NOT NULL DEFAULT 1,
 `version` int(10) unsigned NOT NULL DEFAULT 1,
 `created_at` timestamp NULL DEFAULT NULL,
 `updated_at` timestamp NULL DEFAULT NULL,
 `deleted_at` timestamp NULL DEFAULT NULL,
 PRIMARY KEY (`id`),
 UNIQUE KEY `ports_code_unique` (`code`),
 KEY `ports_country_id_foreign` (`country_id`),
 KEY `ports_other_country_id_foreign` (`other_country_id`),
 KEY `ports_city_id_foreign` (`city_id`),
 KEY `ports_godown_id_foreign` (`godown_id`),
 KEY `ports_name_index` (`name`),
 KEY `ports_status_index` (`status`),
 CONSTRAINT `ports_city_id_foreign` FOREIGN KEY (`city_id`) REFERENCES `cities` (`id`),
 CONSTRAINT `ports_country_id_foreign` FOREIGN KEY (`country_id`) REFERENCES `countries` (`id`),
 CONSTRAINT `ports_godown_id_foreign` FOREIGN KEY (`godown_id`) REFERENCES `godowns` (`id`),
 CONSTRAINT `ports_other_country_id_foreign` FOREIGN KEY (`other_country_id`) REFERENCES `countries` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `permissions` (`name`) VALUES
  ('ports.view'),
  ('ports.create'),
  ('ports.update'),
  ('ports.delete'),
  ('ports.authorize_self'),
  ('ports.input_authorized'),
  ('ports.authorize_others');

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'godowns.view'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'ports.view';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'godowns.create'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'ports.create';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'godowns.update'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'ports.update';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'godowns.delete'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'ports.delete';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'godowns.authorize_self'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'ports.authorize_self';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'godowns.input_authorized'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'ports.input_authorized';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id` AND `held`.`name` = 'godowns.authorize_others'
JOIN `permissions` AS `granted` ON `granted`.`name` = 'ports.authorize_others';

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT `permissions`.`id`, `roles`.`id`
FROM `permissions`
JOIN `roles` ON `roles`.`name` = 'Admin'
WHERE `permissions`.`name` LIKE 'ports.%';

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_18_141647_create_ports_table', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_18_141647_create_ports_table');
