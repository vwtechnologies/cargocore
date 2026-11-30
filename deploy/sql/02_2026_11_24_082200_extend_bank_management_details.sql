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
