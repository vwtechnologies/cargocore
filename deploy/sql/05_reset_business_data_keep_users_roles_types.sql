-- CargoCore: remove all business data, keeping only access control and type masters.
--
-- KEEPS:   users, roles, permissions, permission_role, employee_types,
--          business_types, migrations
-- UNLINKS: every user from their person (users.person_id = NULL) and from all
--          portal companies (company_user emptied)
-- REMOVES: companies (and contacts/addresses/emails/owners/sub-companies),
--          people (and contacts, markas links, company associations, business
--          role assignments, employee profiles, documents, bank accounts),
--          banks, branches, branch contacts, officers, markas, countries,
--          cities, audit history, record locks, cache and active sessions.
--
-- Rows are deleted child-first, so this works with foreign key checks ON
-- (phpMyAdmin's default) and is safe to run again after a partial run.
-- Export a full backup first (phpMyAdmin > Export): this cannot be undone.
-- All users are signed out because sessions are cleared.
-- Uploaded document files under storage/app are not deleted by SQL.

START TRANSACTION;

-- Unlink users from people and companies (users themselves are kept).
UPDATE `users` SET `person_id` = NULL WHERE `person_id` IS NOT NULL;

-- Companies point at their parent company; break that link before deleting.
UPDATE `companies` SET `parent_company_id` = NULL WHERE `parent_company_id` IS NOT NULL;

DELETE FROM `company_user`;
DELETE FROM `person_classifications`;
DELETE FROM `person_companies`;
DELETE FROM `person_contacts`;
DELETE FROM `person_markas`;
DELETE FROM `person_bank_accounts`;
DELETE FROM `employee_profile_type`;
DELETE FROM `employee_profiles`;
DELETE FROM `documents`;
DELETE FROM `bank_officers`;
DELETE FROM `company_owners`;
DELETE FROM `people`;
DELETE FROM `audit_events`;
DELETE FROM `company_emails`;
DELETE FROM `company_contacts`;
DELETE FROM `company_addresses`;
DELETE FROM `sub_companies`;
DELETE FROM `companies`;
DELETE FROM `bank_branch_contacts`;
DELETE FROM `bank_branches`;
DELETE FROM `banks`;
DELETE FROM `markas`;
DELETE FROM `cities`;
DELETE FROM `countries`;
DELETE FROM `record_locks`;
DELETE FROM `cache`;
DELETE FROM `cache_locks`;
DELETE FROM `sessions`;

COMMIT;

-- Restart record numbering from 1 for the emptied tables.
ALTER TABLE `person_classifications` AUTO_INCREMENT = 1;
ALTER TABLE `person_companies` AUTO_INCREMENT = 1;
ALTER TABLE `person_contacts` AUTO_INCREMENT = 1;
ALTER TABLE `person_markas` AUTO_INCREMENT = 1;
ALTER TABLE `person_bank_accounts` AUTO_INCREMENT = 1;
ALTER TABLE `employee_profiles` AUTO_INCREMENT = 1;
ALTER TABLE `documents` AUTO_INCREMENT = 1;
ALTER TABLE `bank_officers` AUTO_INCREMENT = 1;
ALTER TABLE `company_owners` AUTO_INCREMENT = 1;
ALTER TABLE `people` AUTO_INCREMENT = 1;
ALTER TABLE `audit_events` AUTO_INCREMENT = 1;
ALTER TABLE `company_emails` AUTO_INCREMENT = 1;
ALTER TABLE `company_contacts` AUTO_INCREMENT = 1;
ALTER TABLE `company_addresses` AUTO_INCREMENT = 1;
ALTER TABLE `sub_companies` AUTO_INCREMENT = 1;
ALTER TABLE `companies` AUTO_INCREMENT = 1;
ALTER TABLE `bank_branch_contacts` AUTO_INCREMENT = 1;
ALTER TABLE `bank_branches` AUTO_INCREMENT = 1;
ALTER TABLE `banks` AUTO_INCREMENT = 1;
ALTER TABLE `markas` AUTO_INCREMENT = 1;
ALTER TABLE `cities` AUTO_INCREMENT = 1;
ALTER TABLE `countries` AUTO_INCREMENT = 1;
ALTER TABLE `record_locks` AUTO_INCREMENT = 1;
