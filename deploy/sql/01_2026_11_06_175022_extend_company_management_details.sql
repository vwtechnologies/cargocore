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
