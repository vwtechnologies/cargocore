-- CargoCore ERP migration: 2026_11_24_094452_create_bank_branch_contacts_table
-- Generated from the Laravel migration with the MySQL grammar. Import after earlier files in this folder.

create table `bank_branch_contacts` (`id` bigint unsigned not null auto_increment primary key, `bank_branch_id` bigint unsigned not null, `title` varchar(80) not null, `number` varchar(50) not null, `is_primary` tinyint(1) not null default '0', `status` tinyint(1) not null default '1', `version` int unsigned not null default '1', `created_at` timestamp null, `updated_at` timestamp null, `deleted_at` timestamp null, `primary_guard` bigint unsigned as (CASE WHEN is_primary = 1 AND status = 1 AND deleted_at IS NULL THEN bank_branch_id ELSE NULL END) stored) default character set utf8mb4 collate 'utf8mb4_unicode_ci';

alter table `bank_branch_contacts` add constraint `bank_branch_contacts_bank_branch_id_foreign` foreign key (`bank_branch_id`) references `bank_branches` (`id`) on delete restrict;

alter table `bank_branch_contacts` add index `bank_branch_contacts_status_index`(`status`);

alter table `bank_branch_contacts` add unique `bank_branch_contacts_primary_guard_unique`(`primary_guard`);

-- Convert each branch's JSON list of phone numbers into titled rows (PHONE 1, PHONE 2, ...);
-- the first number becomes primary when the branch is active and not deleted
INSERT INTO `bank_branch_contacts` (`bank_branch_id`, `title`, `number`, `is_primary`, `status`, `created_at`, `updated_at`)
SELECT b.`id`,
       CONCAT('PHONE ', i.n + 1),
       LEFT(TRIM(JSON_UNQUOTE(JSON_EXTRACT(b.`phone_numbers`, CONCAT('$[', i.n, ']')))), 50),
       (i.n = 0 AND b.`deleted_at` IS NULL AND b.`status` = 1),
       1, b.`created_at`, b.`updated_at`
FROM `bank_branches` b
JOIN (SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
      UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9
      UNION ALL SELECT 10 UNION ALL SELECT 11 UNION ALL SELECT 12 UNION ALL SELECT 13 UNION ALL SELECT 14
      UNION ALL SELECT 15 UNION ALL SELECT 16 UNION ALL SELECT 17 UNION ALL SELECT 18 UNION ALL SELECT 19) i
  ON i.n < JSON_LENGTH(b.`phone_numbers`)
WHERE b.`phone_numbers` IS NOT NULL
  AND TRIM(JSON_UNQUOTE(JSON_EXTRACT(b.`phone_numbers`, CONCAT('$[', i.n, ']')))) <> ''
ORDER BY b.`id`, i.n;

alter table `bank_branches` drop `phone_numbers`;

-- Record the migration so `php artisan migrate` does not run it again
INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_11_24_094452_create_bank_branch_contacts_table', COALESCE(MAX(`batch`), 0) + 1 FROM `migrations`;
