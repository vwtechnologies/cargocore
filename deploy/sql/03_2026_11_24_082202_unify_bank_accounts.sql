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
