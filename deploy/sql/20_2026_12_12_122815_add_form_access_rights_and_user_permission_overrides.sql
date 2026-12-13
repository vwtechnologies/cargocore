-- CargoCore ERP migration: 2026_12_12_122815_add_form_access_rights_and_user_permission_overrides
-- Adds the three authorization rights (Can Authorize Self Entry, Can Input Authorized, Can Be Authorizer for
-- Another Inputter) to every form, the missing ledger rights (view, edit, delete), the audit rights (see sensitive
-- values, revert changes), and a table of per-user overrides of a role's rights, managed inside each form.
-- Existing roles keep working as before:
--   - any role that could add, edit or delete in a form gets "Can Input Authorized" there;
--   - roles that could open ledgers get ledgers.view, and roles that could add entries get ledgers.update;
--   - the Admin role gets every new right on the forms it can open, and all ledger rights.
-- Super Admin has every permission automatically.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

CREATE TABLE IF NOT EXISTS `user_permission_overrides` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `user_id` bigint unsigned NOT NULL,
  `permission_id` bigint unsigned NOT NULL,
  `allowed` tinyint(1) NOT NULL,
  `created_at` timestamp NULL,
  `updated_at` timestamp NULL,
  UNIQUE KEY `user_permission_overrides_user_id_permission_id_unique` (`user_id`, `permission_id`),
  CONSTRAINT `user_permission_overrides_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `user_permission_overrides_permission_id_foreign` FOREIGN KEY (`permission_id`) REFERENCES `permissions` (`id`) ON DELETE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE 'utf8mb4_unicode_ci';

INSERT IGNORE INTO `permissions` (`name`) VALUES
  ('ledgers.view'), ('ledgers.update'), ('ledgers.delete'),
  ('audit.sensitive'), ('audit.revert'), ('companies.authorize_self'),
  ('companies.input_authorized'), ('companies.authorize_others'), ('geography.authorize_self'),
  ('geography.input_authorized'), ('geography.authorize_others'), ('banks.authorize_self'),
  ('banks.input_authorized'), ('banks.authorize_others'), ('employee-types.authorize_self'),
  ('employee-types.input_authorized'), ('employee-types.authorize_others'), ('business-types.authorize_self'),
  ('business-types.input_authorized'), ('business-types.authorize_others'), ('markas.authorize_self'),
  ('markas.input_authorized'), ('markas.authorize_others'), ('items.authorize_self'),
  ('items.input_authorized'), ('items.authorize_others'), ('godowns.authorize_self'),
  ('godowns.input_authorized'), ('godowns.authorize_others'), ('people.authorize_self'),
  ('people.input_authorized'), ('people.authorize_others'), ('person-accounts.authorize_self'),
  ('person-accounts.input_authorized'), ('person-accounts.authorize_others'), ('associations.authorize_self'),
  ('associations.input_authorized'), ('associations.authorize_others'), ('employee-details.authorize_self'),
  ('employee-details.input_authorized'), ('employee-details.authorize_others'), ('documents.authorize_self'),
  ('documents.input_authorized'), ('documents.authorize_others'), ('users.authorize_self'),
  ('users.input_authorized'), ('users.authorize_others'), ('appearance.authorize_self'),
  ('appearance.input_authorized'), ('appearance.authorize_others'), ('bank-statements.authorize_self'),
  ('bank-statements.input_authorized'), ('bank-statements.authorize_others'), ('ledgers.authorize_self'),
  ('ledgers.input_authorized'), ('ledgers.authorize_others');

-- Can Input Authorized for every role that could add, edit or delete in that form.
INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id`
JOIN `permissions` AS `granted`
  ON `granted`.`name` = CONCAT(SUBSTRING_INDEX(`held`.`name`, '.', 1), '.input_authorized')
WHERE SUBSTRING_INDEX(`held`.`name`, '.', -1) IN ('create', 'update', 'delete')
  AND SUBSTRING_INDEX(`held`.`name`, '.', 1) IN ('companies', 'geography', 'banks', 'employee-types', 'business-types', 'markas', 'items', 'godowns', 'people', 'person-accounts', 'associations', 'employee-details', 'documents', 'users', 'appearance', 'bank-statements', 'ledgers');

-- Ledgers: view for roles that could open ledgers or add entries, edit for roles that could add entries.
INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id`
JOIN `permissions` AS `granted` ON `granted`.`name` = 'ledgers.view'
WHERE `held`.`name` IN ('associations.view', 'ledgers.create');

INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT DISTINCT `granted`.`id`, `permission_role`.`role_id`
FROM `permission_role`
JOIN `permissions` AS `held` ON `held`.`id` = `permission_role`.`permission_id`
JOIN `permissions` AS `granted` ON `granted`.`name` = 'ledgers.update'
WHERE `held`.`name` = 'ledgers.create';

-- Admin: every new right on the forms it can open, and all ledger rights.
INSERT IGNORE INTO `permission_role` (`permission_id`, `role_id`)
SELECT `granted`.`id`, `roles`.`id`
FROM `roles`
JOIN `permissions` AS `granted` ON `granted`.`name` IN ('ledgers.view', 'ledgers.update', 'ledgers.delete', 'audit.sensitive', 'audit.revert', 'companies.authorize_self', 'companies.input_authorized', 'companies.authorize_others', 'geography.authorize_self', 'geography.input_authorized', 'geography.authorize_others', 'banks.authorize_self', 'banks.input_authorized', 'banks.authorize_others', 'employee-types.authorize_self', 'employee-types.input_authorized', 'employee-types.authorize_others', 'business-types.authorize_self', 'business-types.input_authorized', 'business-types.authorize_others', 'markas.authorize_self', 'markas.input_authorized', 'markas.authorize_others', 'items.authorize_self', 'items.input_authorized', 'items.authorize_others', 'godowns.authorize_self', 'godowns.input_authorized', 'godowns.authorize_others', 'people.authorize_self', 'people.input_authorized', 'people.authorize_others', 'person-accounts.authorize_self', 'person-accounts.input_authorized', 'person-accounts.authorize_others', 'associations.authorize_self', 'associations.input_authorized', 'associations.authorize_others', 'employee-details.authorize_self', 'employee-details.input_authorized', 'employee-details.authorize_others', 'documents.authorize_self', 'documents.input_authorized', 'documents.authorize_others', 'users.authorize_self', 'users.input_authorized', 'users.authorize_others', 'appearance.authorize_self', 'appearance.input_authorized', 'appearance.authorize_others', 'bank-statements.authorize_self', 'bank-statements.input_authorized', 'bank-statements.authorize_others', 'ledgers.authorize_self', 'ledgers.input_authorized', 'ledgers.authorize_others')
WHERE `roles`.`name` = 'Admin'
  AND (
    SUBSTRING_INDEX(`granted`.`name`, '.', 1) = 'ledgers'
    OR EXISTS (
      SELECT 1
      FROM `permission_role` AS `admin_rights`
      JOIN `permissions` AS `admin_view` ON `admin_view`.`id` = `admin_rights`.`permission_id`
      WHERE `admin_rights`.`role_id` = `roles`.`id`
        AND `admin_view`.`name` = CONCAT(SUBSTRING_INDEX(`granted`.`name`, '.', 1), '.view')
    )
  );

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_12_122815_add_form_access_rights_and_user_permission_overrides', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_12_122815_add_form_access_rights_and_user_permission_overrides');
