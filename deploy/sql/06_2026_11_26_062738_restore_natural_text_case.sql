-- CargoCore ERP: migration 2026_11_26_062738_restore_natural_text_case
-- Text is no longer forced to uppercase. Converts dropdown values to the new
-- spelling and restores the default employee types and business roles.
-- Safe to run once in phpMyAdmin (SQL tab) on the production database.

START TRANSACTION;

UPDATE `people` SET `gender` = 'Male' WHERE UPPER(`gender`) = 'MALE';
UPDATE `people` SET `gender` = 'Female' WHERE UPPER(`gender`) = 'FEMALE';
UPDATE `people` SET `gender` = 'Other' WHERE UPPER(`gender`) = 'OTHER';
UPDATE `people` SET `gender` = 'Prefer Not to Say' WHERE UPPER(`gender`) = 'PREFER NOT TO SAY';
UPDATE `companies` SET `type` = 'Private Limited' WHERE UPPER(`type`) = 'PRIVATE LIMITED';
UPDATE `companies` SET `type` = 'Public Limited' WHERE UPPER(`type`) = 'PUBLIC LIMITED';
UPDATE `companies` SET `type` = 'Partnership' WHERE UPPER(`type`) = 'PARTNERSHIP';
UPDATE `companies` SET `type` = 'Sole Proprietorship' WHERE UPPER(`type`) = 'SOLE PROPRIETORSHIP';
UPDATE `companies` SET `type` = 'Other' WHERE UPPER(`type`) = 'OTHER';
UPDATE `person_bank_accounts` SET `account_type` = 'Current' WHERE UPPER(`account_type`) = 'CURRENT';
UPDATE `person_bank_accounts` SET `account_type` = 'Savings' WHERE UPPER(`account_type`) = 'SAVINGS';
UPDATE `person_bank_accounts` SET `account_type` = 'Foreign Currency' WHERE UPPER(`account_type`) = 'FOREIGN CURRENCY';
UPDATE `person_bank_accounts` SET `account_type` = 'Other' WHERE UPPER(`account_type`) = 'OTHER';

UPDATE `employee_types` SET `name` = 'Managing Director' WHERE BINARY `name` = 'MANAGING DIRECTOR';
UPDATE `employee_types` SET `name` = 'Shareholders' WHERE BINARY `name` = 'SHAREHOLDERS';
UPDATE `employee_types` SET `name` = 'Bank Accounts Manager' WHERE BINARY `name` = 'BANK ACCOUNTS MANAGER';
UPDATE `employee_types` SET `name` = 'Customer Accounts Manager' WHERE BINARY `name` = 'CUSTOMER ACCOUNTS MANAGER';
UPDATE `employee_types` SET `name` = 'Godown Manager' WHERE BINARY `name` = 'GODOWN MANAGER';
UPDATE `employee_types` SET `name` = 'Container, Truck & Car Attendant' WHERE BINARY `name` = 'CONTAINER, TRUCK & CAR ATTENDANT';
UPDATE `employee_types` SET `name` = 'Office Boy' WHERE BINARY `name` = 'OFFICE BOY';
UPDATE `employee_types` SET `name` = 'Consultant' WHERE BINARY `name` = 'CONSULTANT';
UPDATE `employee_types` SET `name` = 'Lawyer' WHERE BINARY `name` = 'LAWYER';
UPDATE `employee_types` SET `name` = 'Cook' WHERE BINARY `name` = 'COOK';
UPDATE `business_types` SET `name` = 'Carry' WHERE BINARY `name` = 'CARRY';
UPDATE `business_types` SET `name` = 'Small Sale' WHERE BINARY `name` = 'SMALL SALE';
UPDATE `business_types` SET `name` = 'Vendor' WHERE BINARY `name` = 'VENDOR';
UPDATE `business_types` SET `name` = 'Shareholder' WHERE BINARY `name` = 'SHAREHOLDER';
UPDATE `business_types` SET `name` = 'TP' WHERE BINARY `name` = 'TP';
UPDATE `business_types` SET `name` = 'Agent' WHERE BINARY `name` = 'AGENT';
UPDATE `business_types` SET `name` = 'Employee' WHERE BINARY `name` = 'EMPLOYEE';
UPDATE `business_types` SET `name` = 'Loan' WHERE BINARY `name` = 'LOAN';
UPDATE `business_types` SET `name` = 'Amanat' WHERE BINARY `name` = 'AMANAT';
UPDATE `business_types` SET `name` = 'TT' WHERE BINARY `name` = 'TT';
UPDATE `business_types` SET `name` = 'Customer' WHERE BINARY `name` = 'CUSTOMER';
UPDATE `business_types` SET `name` = 'Exporter' WHERE BINARY `name` = 'EXPORTER';
UPDATE `business_types` SET `name` = 'Consignee' WHERE BINARY `name` = 'CONSIGNEE';
UPDATE `business_types` SET `name` = 'Beneficiary' WHERE BINARY `name` = 'BENEFICIARY';
UPDATE `business_types` SET `name` = 'Employer' WHERE BINARY `name` = 'EMPLOYER';

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_11_26_062738_restore_natural_text_case', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_11_26_062738_restore_natural_text_case');

COMMIT;
