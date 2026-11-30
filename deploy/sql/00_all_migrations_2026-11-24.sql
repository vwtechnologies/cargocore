-- CargoCore ERP: all migrations added in commit 7445657, in order.
-- Back up the production database before importing.
-- Requires MySQL 5.7+ or MariaDB 10.2+ (stored generated columns and JSON functions).
-- Import this file OR the four numbered files, not both.

-- CargoCore ERP migration: 2026_11_06_175022_extend_company_management_details
-- Generated from the Laravel migration with the MySQL grammar. Import after earlier files in this folder.

alter table `companies` add `type` varchar(80) null;

alter table `companies` add `parent_company_id` bigint unsigned null;

alter table `companies` add constraint `companies_parent_company_id_foreign` foreign key (`parent_company_id`) references `companies` (`id`) on delete restrict;

alter table `companies` add `ntn` varchar(100) null;

alter table `companies` add `strn` varchar(100) null;

alter table `companies` add `weboc_id` varchar(100) null;

alter table `companies` add `psw_id` varchar(100) null;

create table `company_contacts` (`id` bigint unsigned not null auto_increment primary key, `company_id` bigint unsigned not null, `status` tinyint(1) not null default '1', `version` int unsigned not null default '1', `created_at` timestamp null, `updated_at` timestamp null, `deleted_at` timestamp null, `title` varchar(80) not null, `is_primary` tinyint(1) not null default '0', `primary_guard` bigint unsigned as (CASE WHEN is_primary = 1 AND status = 1 AND deleted_at IS NULL THEN company_id ELSE NULL END) stored, `number` varchar(50) not null) default character set utf8mb4 collate 'utf8mb4_unicode_ci';

alter table `company_contacts` add constraint `company_contacts_company_id_foreign` foreign key (`company_id`) references `companies` (`id`) on delete restrict;

alter table `company_contacts` add index `company_contacts_status_index`(`status`);

alter table `company_contacts` add unique `company_contacts_primary_guard_unique`(`primary_guard`);

create table `company_emails` (`id` bigint unsigned not null auto_increment primary key, `company_id` bigint unsigned not null, `status` tinyint(1) not null default '1', `version` int unsigned not null default '1', `created_at` timestamp null, `updated_at` timestamp null, `deleted_at` timestamp null, `title` varchar(80) not null, `is_primary` tinyint(1) not null default '0', `primary_guard` bigint unsigned as (CASE WHEN is_primary = 1 AND status = 1 AND deleted_at IS NULL THEN company_id ELSE NULL END) stored, `email` varchar(255) not null) default character set utf8mb4 collate 'utf8mb4_unicode_ci';

alter table `company_emails` add constraint `company_emails_company_id_foreign` foreign key (`company_id`) references `companies` (`id`) on delete restrict;

alter table `company_emails` add index `company_emails_status_index`(`status`);

alter table `company_emails` add unique `company_emails_primary_guard_unique`(`primary_guard`);

create table `company_addresses` (`id` bigint unsigned not null auto_increment primary key, `company_id` bigint unsigned not null, `status` tinyint(1) not null default '1', `version` int unsigned not null default '1', `created_at` timestamp null, `updated_at` timestamp null, `deleted_at` timestamp null, `title` varchar(80) not null, `is_primary` tinyint(1) not null default '0', `primary_guard` bigint unsigned as (CASE WHEN is_primary = 1 AND status = 1 AND deleted_at IS NULL THEN company_id ELSE NULL END) stored, `address_line_1` text not null, `address_line_2` text null, `country_id` bigint unsigned null, `city_id` bigint unsigned null, `postal_code` varchar(30) null) default character set utf8mb4 collate 'utf8mb4_unicode_ci';

alter table `company_addresses` add constraint `company_addresses_company_id_foreign` foreign key (`company_id`) references `companies` (`id`) on delete restrict;

alter table `company_addresses` add constraint `company_addresses_country_id_foreign` foreign key (`country_id`) references `countries` (`id`) on delete restrict;

alter table `company_addresses` add constraint `company_addresses_city_id_foreign` foreign key (`city_id`) references `cities` (`id`) on delete restrict;

alter table `company_addresses` add index `company_addresses_status_index`(`status`);

alter table `company_addresses` add unique `company_addresses_primary_guard_unique`(`primary_guard`);

create table `company_owners` (`id` bigint unsigned not null auto_increment primary key, `company_id` bigint unsigned not null, `status` tinyint(1) not null default '1', `version` int unsigned not null default '1', `created_at` timestamp null, `updated_at` timestamp null, `deleted_at` timestamp null, `person_id` bigint unsigned null, `name` varchar(255) not null, `cnic` varchar(13) null, `designation` varchar(255) null, `ownership_percentage` decimal(5, 2) null) default character set utf8mb4 collate 'utf8mb4_unicode_ci';

alter table `company_owners` add constraint `company_owners_company_id_foreign` foreign key (`company_id`) references `companies` (`id`) on delete restrict;

alter table `company_owners` add constraint `company_owners_person_id_foreign` foreign key (`person_id`) references `people` (`id`) on delete restrict;

alter table `company_owners` add index `company_owners_status_index`(`status`);

-- Copy each company's existing single contact number and address into the new titled tables
INSERT INTO `company_contacts` (`company_id`, `title`, `number`, `status`, `is_primary`, `created_at`, `updated_at`)
SELECT `id`, 'PRIMARY', `contact_number`, 1, 1, `created_at`, `updated_at`
FROM `companies`
WHERE `deleted_at` IS NULL AND `contact_number` IS NOT NULL AND `contact_number` <> '' AND `contact_number` <> '0'
ORDER BY `id`;

INSERT INTO `company_addresses` (`company_id`, `title`, `address_line_1`, `status`, `is_primary`, `created_at`, `updated_at`)
SELECT `id`, 'PRIMARY', `address`, 1, 1, `created_at`, `updated_at`
FROM `companies`
WHERE `deleted_at` IS NULL AND `address` IS NOT NULL AND `address` <> '' AND `address` <> '0'
ORDER BY `id`;

alter table `person_bank_accounts` add `company_id` bigint unsigned null;

alter table `person_bank_accounts` add constraint `person_bank_accounts_company_id_foreign` foreign key (`company_id`) references `companies` (`id`) on delete restrict;

alter table `person_bank_accounts` add `company_address_id` bigint unsigned null;

alter table `person_bank_accounts` add constraint `person_bank_accounts_company_address_id_foreign` foreign key (`company_address_id`) references `company_addresses` (`id`) on delete restrict;

-- Record the migration so `php artisan migrate` does not run it again
INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_11_06_175022_extend_company_management_details', COALESCE(MAX(`batch`), 0) + 1 FROM `migrations`;

-- CargoCore ERP migration: 2026_11_24_082200_extend_bank_management_details
-- Generated from the Laravel migration with the MySQL grammar. Import after earlier files in this folder.

alter table `banks` add `bank_code` varchar(20) null after `short_name`;

alter table `banks` add `swift_code` varchar(11) null after `bank_code`;

alter table `banks` add `contact_number` varchar(50) null after `help_line`;

alter table `banks` add `internet_banking_url` varchar(255) null after `website`;

alter table `banks` add `corporate_banking_url` varchar(255) null after `internet_banking_url`;

alter table `banks` add `trade_hub_name` varchar(255) null after `address`;

alter table `banks` add `trade_hub_contact` varchar(50) null after `trade_hub_name`;

alter table `banks` add `trade_hub_email` varchar(255) null after `trade_hub_contact`;

alter table `banks` add `trade_hub_address` text null after `trade_hub_email`;

alter table `bank_branches` add `email` varchar(255) null after `phone_numbers`;

alter table `bank_branches` add `portal_url` varchar(255) null after `email`;

-- Record the migration so `php artisan migrate` does not run it again
INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_11_24_082200_extend_bank_management_details', COALESCE(MAX(`batch`), 0) + 1 FROM `migrations`;

-- CargoCore ERP migration: 2026_11_24_082202_unify_bank_accounts
-- Generated from the Laravel migration with the MySQL grammar. Import after earlier files in this folder.

alter table `person_bank_accounts` modify `person_id` bigint unsigned null;

alter table `person_bank_accounts` add `short_title` varchar(100) null after `account_title`;

alter table `person_bank_accounts` add `account_holder_name` varchar(255) null after `short_title`;

alter table `person_bank_accounts` add `account_holder_cnic` varchar(13) null after `account_holder_name`;

alter table `person_bank_accounts` add `authorized_signatory_name` varchar(255) null after `account_holder_cnic`;

alter table `person_bank_accounts` add `authorized_signatory_cnic` varchar(13) null after `authorized_signatory_name`;

alter table `person_bank_accounts` add `account_type` varchar(50) null after `authorized_signatory_cnic`;

alter table `person_bank_accounts` add `opening_balance_date` date null after `account_type`;

alter table `person_bank_accounts` add `opening_balance` decimal(19, 2) null after `opening_balance_date`;

alter table `person_bank_accounts` add `is_cheque` tinyint(1) not null default '0';

alter table `person_bank_accounts` add `is_beneficiary` tinyint(1) not null default '0';

alter table `person_bank_accounts` add `is_employee` tinyint(1) not null default '0';

alter table `person_bank_accounts` add `is_company` tinyint(1) not null default '0';

alter table `person_bank_accounts` add `is_our_account` tinyint(1) not null default '0';

alter table `person_bank_accounts` add `is_other` tinyint(1) not null default '0';

alter table `person_bank_accounts` add index `person_bank_accounts_is_cheque_index`(`is_cheque`);

alter table `person_bank_accounts` add index `person_bank_accounts_is_beneficiary_index`(`is_beneficiary`);

alter table `person_bank_accounts` add index `person_bank_accounts_is_employee_index`(`is_employee`);

alter table `person_bank_accounts` add index `person_bank_accounts_is_company_index`(`is_company`);

alter table `person_bank_accounts` add index `person_bank_accounts_is_our_account_index`(`is_our_account`);

alter table `person_bank_accounts` add index `person_bank_accounts_is_other_index`(`is_other`);

update `person_bank_accounts` set `is_our_account` = 1 where `company_id` is not null;

-- Record the migration so `php artisan migrate` does not run it again
INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_11_24_082202_unify_bank_accounts', COALESCE(MAX(`batch`), 0) + 1 FROM `migrations`;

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
