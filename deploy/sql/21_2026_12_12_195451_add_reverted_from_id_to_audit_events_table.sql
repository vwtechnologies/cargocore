-- CargoCore ERP migration: 2026_12_12_195451_add_reverted_from_id_to_audit_events_table
-- Links a revert in the audit history to the change it undid, so the history shows what each revert reversed.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

ALTER TABLE `audit_events`
  ADD COLUMN IF NOT EXISTS `reverted_from_id` bigint unsigned NULL AFTER `changes`;

SET @has_reverted_from_fk := (
  SELECT COUNT(*) FROM `information_schema`.`TABLE_CONSTRAINTS`
  WHERE `CONSTRAINT_SCHEMA` = DATABASE()
    AND `TABLE_NAME` = 'audit_events'
    AND `CONSTRAINT_NAME` = 'audit_events_reverted_from_id_foreign'
);
SET @add_reverted_from_fk := IF(@has_reverted_from_fk = 0,
  'ALTER TABLE `audit_events` ADD CONSTRAINT `audit_events_reverted_from_id_foreign` FOREIGN KEY (`reverted_from_id`) REFERENCES `audit_events` (`id`) ON DELETE RESTRICT',
  'SELECT 1');
PREPARE add_reverted_from_fk FROM @add_reverted_from_fk;
EXECUTE add_reverted_from_fk;
DEALLOCATE PREPARE add_reverted_from_fk;

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_12_195451_add_reverted_from_id_to_audit_events_table', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_12_195451_add_reverted_from_id_to_audit_events_table');
