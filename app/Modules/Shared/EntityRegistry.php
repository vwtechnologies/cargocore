<?php

namespace App\Modules\Shared;

use App\Models;
use App\Models\Concerns\HasDisplaySequence;

/** Declarative field contracts shared by validation, API documentation and forms. */
class EntityRegistry
{
    public static function all(): array
    {
        $name = ['label' => 'Name', 'required' => true, 'max' => 255];
        $short = ['label' => 'Short name', 'max' => 50];
        $status = ['label' => 'Status', 'type' => 'boolean', 'default' => true];
        $website = ['label' => 'Website', 'type' => 'url', 'max' => 255];
        $address = ['label' => 'Address', 'type' => 'textarea', 'max' => 5000];
        $phone = ['label' => 'Contact number', 'max' => 50];
        $ref = fn (string $label, string $entity, bool $required = true): array => ['label' => $label, 'type' => 'reference', 'entity' => $entity, 'required' => $required];
        /** One account register: the person tab and the central Bank Accounts page share these fields. */
        $accountFields = [
            'country_id' => $ref('Country', 'countries') + ['virtual' => true], 'city_id' => $ref('City', 'cities') + ['virtual' => true, 'depends' => 'country_id'],
            'bank_id' => $ref('Bank', 'banks') + ['virtual' => true], 'bank_branch_id' => $ref('Branch', 'branches') + ['depends' => 'city_id'],
            'account_number' => ['label' => 'Account number', 'max' => 100], 'iban' => ['label' => 'IBAN', 'max' => 34], 'account_title' => ['label' => 'Account title', 'required' => true, 'max' => 255], 'short_title' => ['label' => 'Short title', 'max' => 100],
            'held_as' => ['label' => 'Account held as', 'type' => 'combobox', 'options' => Models\PersonBankAccount::HOLDING_TYPES, 'max' => 30], 'second_person_id' => $ref('Second linked person', 'people', false), 'third_person_id' => $ref('Third linked person', 'people', false),
            'account_holder_name' => ['label' => 'Account holder name', 'max' => 255], 'account_holder_cnic' => ['label' => 'Account holder CNIC / NIC', 'max' => 13], 'account_ntn' => ['label' => 'Account NTN', 'max' => 50],
            'father_name' => ['label' => 'Account holder father name', 'max' => 255], 'mother_name' => ['label' => 'Account holder mother name', 'max' => 255],
            'authorized_signatory_name' => ['label' => 'Account holder signatory name', 'max' => 255], 'authorized_signatory_cnic' => ['label' => 'Account holder signatory CNIC', 'max' => 13], 'authorized_signatory_type' => ['label' => 'Account holder signatory type', 'type' => 'combobox', 'options' => Models\PersonBankAccount::SIGNATORY_TYPES, 'max' => 30],
            'second_signatory_name' => ['label' => 'Account holder signatory 2 name', 'max' => 255], 'second_signatory_cnic' => ['label' => 'Account holder signatory 2 CNIC', 'max' => 13], 'second_signatory_type' => ['label' => 'Account holder signatory 2 type', 'type' => 'combobox', 'options' => Models\PersonBankAccount::SIGNATORY_TYPES, 'max' => 30],
            'third_signatory_name' => ['label' => 'Account holder signatory 3 name', 'max' => 255], 'third_signatory_cnic' => ['label' => 'Account holder signatory 3 CNIC', 'max' => 13], 'third_signatory_type' => ['label' => 'Account holder signatory 3 type', 'type' => 'combobox', 'options' => Models\PersonBankAccount::SIGNATORY_TYPES, 'max' => 30],
            'signing_rule' => ['label' => 'Signing rule', 'type' => 'combobox', 'options' => Models\PersonBankAccount::SIGNING_RULES, 'max' => 40],
            'address' => ['label' => 'Account address', 'type' => 'textarea', 'max' => 5000], 'mobile_number' => ['label' => 'Mobile number 1', 'max' => 50],
            'mobile_number_2' => ['label' => 'Mobile number 2', 'max' => 50], 'contact_number_1' => ['label' => 'Contact number 1', 'max' => 50], 'contact_number_2' => ['label' => 'Contact number 2', 'max' => 50], 'contact_number_3' => ['label' => 'Contact number 3', 'max' => 50],
            'account_email' => ['label' => 'Account email address', 'type' => 'email', 'max' => 255], 'account_opening_date' => ['label' => 'Account opening date', 'type' => 'date'],
            'sms_number_1' => ['label' => 'SMS number 1', 'max' => 50], 'sms_number_1_with_balance' => ['label' => 'SMS 1 with balance', 'type' => 'boolean', 'default' => false],
            'sms_number_2' => ['label' => 'SMS number 2', 'max' => 50], 'sms_number_2_with_balance' => ['label' => 'SMS 2 with balance', 'type' => 'boolean', 'default' => false],
            'internet_banking_link_1' => ['label' => 'Internet banking link 1', 'type' => 'url', 'max' => 255], 'internet_banking_link_2' => ['label' => 'Internet banking link 2', 'type' => 'url', 'max' => 255], 'internet_banking_link_3' => ['label' => 'Internet banking link 3', 'type' => 'url', 'max' => 255],
            'internet_banking_username' => ['label' => 'Login username', 'max' => 100],
            'internet_banking_status' => ['label' => 'Internet banking', 'type' => 'combobox', 'options' => Models\PersonBankAccount::BANKING_STATUSES, 'max' => 30],
            'internet_banking_types' => ['label' => 'Internet banking type', 'type' => 'list', 'options' => Models\PersonBankAccount::BANKING_TYPES],
            'email_statement_periods' => ['label' => 'Email statement period', 'type' => 'list', 'options' => Models\PersonBankAccount::STATEMENT_PERIODS],
            'sms_alert' => ['label' => 'SMS alert', 'type' => 'combobox', 'options' => Models\PersonBankAccount::SMS_ALERTS, 'max' => 20],
            'account_type' => ['label' => 'Account type', 'type' => 'combobox', 'options' => ['Current', 'Savings', 'Foreign Currency', 'Other'], 'max' => 50],
            'currency' => ['label' => 'A/C currency', 'type' => 'combobox', 'options' => ['PKR', 'USD', 'AED', 'EUR', 'GBP', 'CNY'], 'max' => 10],
            'is_cheque' => ['label' => 'Cheque', 'type' => 'boolean', 'default' => false], 'is_beneficiary' => ['label' => 'Beneficiary', 'type' => 'boolean', 'default' => false], 'is_employee' => ['label' => 'Employee', 'type' => 'boolean', 'default' => false],
            'is_company' => ['label' => 'Company', 'type' => 'boolean', 'default' => false], 'is_our_account' => ['label' => 'Our account', 'type' => 'boolean', 'default' => false], 'is_other' => ['label' => 'Other', 'type' => 'boolean', 'default' => false],
            'company_id' => $ref('Legal Account Company', 'companies', false), 'company_address_id' => $ref('Company Address', 'company-addresses', false) + ['depends' => 'company_id'],
            'opening_balance_date' => ['label' => 'Opening balance date', 'type' => 'date'], 'opening_balance' => ['label' => 'Opening balance', 'type' => 'money'], 'status' => $status,
        ];
        $def = fn (string $label, string $model, string $module, ?string $prefix, array $fields, ?array $parent = null): array => compact('label', 'model', 'module', 'prefix', 'fields', 'parent');

        return array_map(fn (array $definition): array => self::withDisplaySequence($definition), [
            'companies' => $def('Companies', Models\Company::class, 'companies', 'COM', [
                'name' => ['label' => 'Company Name', 'required' => true, 'max' => 255], 'short_name' => $short, 'type' => ['label' => 'Type', 'type' => 'combobox', 'options' => ['Private Limited', 'Public Limited', 'Partnership', 'Sole Proprietorship', 'Other'], 'max' => 80], 'parent_company_id' => $ref('Parent Company', 'companies', false), 'parent_link' => ['label' => 'Link to Parent', 'type' => 'combobox', 'options' => Models\Company::PARENT_LINKS, 'max' => 10], 'ntn' => ['label' => 'NTN', 'max' => 100], 'strn' => ['label' => 'STRN', 'max' => 100], 'weboc_id' => ['label' => 'WeBOC ID', 'max' => 100], 'psw_id' => ['label' => 'PSW ID', 'max' => 100], 'address' => $address, 'contact_number' => $phone, 'fax_number' => ['label' => 'Fax number', 'max' => 50], 'website' => $website, 'status' => $status, 'is_default' => ['label' => 'Default company', 'type' => 'boolean'],
            ]),
            'company-contacts' => $def('Company Contact Numbers', Models\CompanyContact::class, 'companies', null, [
                'title' => ['label' => 'Title', 'required' => true, 'max' => 80], 'number' => ['label' => 'Number', 'required' => true, 'max' => 50], 'is_primary' => ['label' => 'Primary', 'type' => 'boolean'], 'status' => $status,
            ], ['entity' => 'companies', 'key' => 'company_id']),
            'company-emails' => $def('Company Emails', Models\CompanyEmail::class, 'companies', null, [
                'title' => ['label' => 'Title', 'required' => true, 'max' => 80], 'email' => ['label' => 'Email', 'type' => 'email', 'required' => true], 'is_primary' => ['label' => 'Primary', 'type' => 'boolean'], 'status' => $status,
            ], ['entity' => 'companies', 'key' => 'company_id']),
            'company-addresses' => $def('Company Addresses', Models\CompanyAddress::class, 'companies', null, [
                'title' => ['label' => 'Title', 'required' => true, 'max' => 80], 'address_line_1' => ['label' => 'Address Line 1', 'required' => true, 'max' => 5000], 'address_line_2' => ['label' => 'Address Line 2', 'max' => 5000],
                'country_id' => $ref('Country', 'countries', false), 'city_id' => $ref('City', 'cities', false) + ['depends' => 'country_id'], 'postal_code' => ['label' => 'Postal Code', 'max' => 30], 'is_primary' => ['label' => 'Primary', 'type' => 'boolean'], 'status' => $status,
            ], ['entity' => 'companies', 'key' => 'company_id']),
            'company-owners' => $def('Owners / Representatives', Models\CompanyOwner::class, 'companies', null, [
                'person_id' => $ref('Person', 'people', false), 'name' => ['label' => 'Name', 'max' => 255], 'cnic' => ['label' => 'CNIC', 'max' => 13], 'designation' => ['label' => 'Designation', 'max' => 255], 'ownership_percentage' => ['label' => 'Ownership %', 'type' => 'money'], 'status' => $status,
            ], ['entity' => 'companies', 'key' => 'company_id']),
            'countries' => $def('Countries', Models\Country::class, 'geography', 'CTY', [
                'name' => $name + ['unique' => true], 'short_name' => ['label' => 'Short name', 'max' => 20], 'currency' => ['label' => 'Currency', 'max' => 20], 'dial_code' => ['label' => 'Dial code', 'max' => 20], 'display_sequence' => ['label' => 'Display order', 'type' => 'number', 'default' => 1, 'min' => 1], 'status' => $status,
            ]),
            'cities' => $def('Cities', Models\City::class, 'geography', 'CIT', [
                'code' => ['label' => 'City code', 'max' => 50, 'unique' => true, 'immutable' => true], 'name' => $name, 'short_name_1' => ['label' => 'Short name 1', 'max' => 50], 'short_name_2' => ['label' => 'Short name 2', 'max' => 50], 'status' => $status,
            ], ['entity' => 'countries', 'key' => 'country_id']),
            'banks' => $def('Banks', Models\Bank::class, 'banks', 'BNK', [
                'name' => $name, 'short_name' => $short, 'bank_code' => ['label' => 'Bank code', 'max' => 20], 'swift_code' => ['label' => 'SWIFT code', 'max' => 11], 'country_id' => $ref('Country', 'countries', false),
                'uan' => ['label' => 'UAN', 'max' => 50], 'help_line' => ['label' => 'Help line', 'max' => 50], 'contact_number' => $phone, 'e_bank' => ['label' => 'E-Bank', 'max' => 255],
                'website' => ['label' => 'Main website', 'type' => 'url', 'max' => 255], 'internet_banking_url' => ['label' => 'Internet banking URL', 'type' => 'url', 'max' => 255], 'corporate_banking_url' => ['label' => 'Corporate banking portal URL', 'type' => 'url', 'max' => 255], 'address' => $address,
                'trade_hub_name' => ['label' => 'Centralized trade hub', 'max' => 255], 'trade_hub_contact' => ['label' => 'Trade hub contact', 'max' => 50], 'trade_hub_email' => ['label' => 'Trade hub email', 'type' => 'email'], 'trade_hub_address' => ['label' => 'Trade hub address', 'type' => 'textarea', 'max' => 5000], 'status' => $status,
            ]),
            'branches' => $def('Branches', Models\BankBranch::class, 'banks', 'BRN', [
                'name' => $name, 'country_id' => $ref('Country', 'countries') + ['virtual' => true], 'city_id' => $ref('City', 'cities') + ['depends' => 'country_id'],
                'branch_code' => ['label' => 'Branch code', 'max' => 50], 'nift_code' => ['label' => 'NIFT code', 'max' => 50], 'address' => $address, 'email' => ['label' => 'Branch email', 'type' => 'email'], 'portal_url' => ['label' => 'Branch portal URL', 'type' => 'url', 'max' => 255], 'status' => $status,
            ], ['entity' => 'banks', 'key' => 'bank_id']),
            'branch-contacts' => $def('Branch Contact Numbers', Models\BankBranchContact::class, 'banks', null, [
                'title' => ['label' => 'Title', 'required' => true, 'max' => 80], 'number' => ['label' => 'Number', 'required' => true, 'max' => 50], 'is_primary' => ['label' => 'Primary', 'type' => 'boolean'], 'status' => $status,
            ], ['entity' => 'branches', 'key' => 'bank_branch_id']),
            'officers' => $def('Bank officers', Models\BankOfficer::class, 'banks', null, [
                'person_id' => $ref('Person', 'people'), 'bank_branch_id' => $ref('Branch', 'branches', false), 'designation' => ['label' => 'Officer designation', 'required' => true, 'max' => 255], 'contact_number' => $phone, 'contact_number_2' => ['label' => 'Contact number 2', 'max' => 50], 'contact_number_3' => ['label' => 'Contact number 3', 'max' => 50], 'email' => ['label' => 'Email address', 'type' => 'email'], 'status' => $status,
            ], ['entity' => 'banks', 'key' => 'bank_id']),
            'employee-types' => $def('Employee types', Models\EmployeeType::class, 'employee-types', 'EMP', [
                'name' => $name + ['unique' => true], 'status' => $status,
            ]),
            'business-types' => $def('Business roles', Models\BusinessType::class, 'business-types', 'BUS', ['name' => $name + ['unique' => true], 'status' => $status]),
            'markas' => $def('Marka', Models\Marka::class, 'markas', null, [
                'code' => ['label' => 'Marka code', 'required' => true, 'max' => 50, 'unique' => true, 'immutable' => true], 'description' => ['label' => 'Marka description', 'type' => 'textarea', 'required' => true, 'max' => 5000], 'status' => $status,
            ]),
            'items' => $def('Items', Models\Item::class, 'items', 'ITM', [
                'name' => ['label' => 'Item name', 'required' => true, 'max' => 255], 'description' => ['label' => 'Item description', 'type' => 'textarea', 'max' => 5000], 'status' => $status,
            ]),
            'sub-items' => $def('Sub-items', Models\SubItem::class, 'items', 'SIT', [
                'name' => ['label' => 'Sub-item name', 'required' => true, 'max' => 255], 'description' => ['label' => 'Sub-item description', 'type' => 'textarea', 'max' => 5000],
                'carry_rate' => ['label' => 'Carry rate', 'type' => 'money', 'default' => '0.00'], 'mall_rate' => ['label' => 'Mall rate', 'type' => 'money', 'default' => '0.00'], 'status' => $status,
            ], ['entity' => 'items', 'key' => 'item_id']),
            'godowns' => $def('Godowns', Models\Godown::class, 'godowns', 'GDN', [
                'name' => ['label' => 'Godown name', 'required' => true, 'max' => 255], 'country_id' => $ref('Country', 'countries') + ['virtual' => true],
                'city_id' => $ref('City', 'cities') + ['depends' => 'country_id'], 'address' => ['label' => 'Godown address', 'type' => 'textarea', 'max' => 5000], 'status' => $status,
            ]),
            'ports' => $def('Ports', Models\Port::class, 'ports', 'PRT', [
                'name' => ['label' => 'Port name', 'required' => true, 'max' => 255], 'country_id' => $ref('From country', 'countries'), 'other_country_id' => $ref('To country', 'countries'),
                'city_id' => $ref('Port city', 'cities') + ['depends' => 'other_country_id'], 'godown_id' => $ref('Closest godown', 'godowns', false),
                'transport_modes' => ['label' => 'Goods come by', 'type' => 'list', 'required' => true, 'options' => Models\Port::TRANSPORT_MODES], 'status' => $status,
            ]),
            'trade-parties' => $def('Trade Parties', Models\TradeParty::class, 'trade-parties', 'TRP', [
                'company_id' => $ref('Company', 'companies'), 'party_types' => ['label' => 'Party type', 'type' => 'list', 'required' => true, 'options' => Models\TradeParty::PARTY_TYPES], 'status' => $status,
            ]),
            'people' => $def('People', Models\Person::class, 'people', 'PER', [
                'name' => ['label' => 'Full name', 'required' => true, 'max' => 255], 'father_husband_name' => ['label' => 'Father / husband name', 'max' => 255], 'mother_name' => ['label' => 'Mother name', 'max' => 255],
                'cnic' => ['label' => 'CNIC', 'max' => 13, 'unique' => true], 'passport_number' => ['label' => 'Passport number', 'max' => 50], 'date_of_birth' => ['label' => 'Date of birth', 'type' => 'date'], 'gender' => ['label' => 'Gender', 'type' => 'combobox', 'options' => ['Male', 'Female', 'Other', 'Prefer Not to Say'], 'max' => 50],
                'ntn' => ['label' => 'NTN', 'max' => 50], 'strn' => ['label' => 'STRN', 'max' => 50], 'city_id' => $ref('Place (city)', 'cities', false), 'joining_date' => ['label' => 'Joining date', 'type' => 'date'], 'place' => ['label' => 'Place', 'max' => 255], 'comments' => ['label' => 'Comments', 'type' => 'textarea', 'max' => 10000], 'status' => $status, 'is_employee' => ['label' => 'Employee', 'type' => 'boolean', 'default' => false],
            ]),
            'contacts' => $def('Contacts', Models\PersonContact::class, 'people', null, [
                'label' => ['label' => 'Label', 'max' => 80], 'address' => $address, 'phone' => ['label' => 'Phone number', 'max' => 50], 'mobile' => ['label' => 'Mobile number', 'max' => 50], 'other_number' => ['label' => 'Other number', 'max' => 50], 'email' => ['label' => 'Email address', 'type' => 'email'], 'status' => $status,
            ], ['entity' => 'people', 'key' => 'person_id']),
            'person-markas' => $def('Markas', Models\PersonMarka::class, 'markas', null, [
                'marka_id' => $ref('Marka code', 'markas'), 'status' => $status,
            ], ['entity' => 'people', 'key' => 'person_id']),
            'accounts' => $def('Bank accounts', Models\PersonBankAccount::class, 'person-accounts', null, $accountFields, ['entity' => 'people', 'key' => 'person_id']),
            'bank-accounts' => $def('Bank accounts', Models\PersonBankAccount::class, 'person-accounts', null, ['person_id' => $ref('Linked person', 'people', false)] + $accountFields),
            'associations' => $def('Company associations', Models\PersonCompany::class, 'associations', null, [
                'company_id' => $ref('Company', 'companies'), 'status' => $status,
            ], ['entity' => 'people', 'key' => 'person_id']),
            'classifications' => $def('Business role assignments', Models\PersonClassification::class, 'associations', null, [
                'business_type_id' => $ref('Business role', 'business-types'), 'opening_balance' => ['label' => 'Opening amount (PKR)', 'type' => 'money'], 'status' => $status,
            ], ['entity' => 'associations', 'key' => 'person_company_id']),
            'cheques' => $def('Cheques', Models\Cheque::class, 'cheques', 'CHQ', [
                'direction' => ['label' => 'Received or issued', 'type' => 'combobox', 'options' => Models\Cheque::DIRECTIONS, 'required' => true, 'max' => 20, 'default' => 'Received'],
                'country_id' => $ref('Country', 'countries'), 'bank_id' => $ref('Bank name', 'banks') + ['depends' => 'country_id'], 'bank_branch_id' => $ref('Branch', 'branches', false) + ['depends' => 'bank_id'],
                'person_bank_account_id' => $ref('Cheque account', 'bank-accounts', false), 'account_title' => ['label' => 'Account title', 'max' => 255], 'account_number' => ['label' => 'Account number', 'max' => 100],
                'cheque_number' => ['label' => 'Cheque number', 'required' => true, 'max' => 50], 'amount' => ['label' => 'Cheque amount', 'type' => 'money', 'required' => true], 'cheque_date' => ['label' => 'Cheque date', 'type' => 'date', 'required' => true],
                'crossing' => ['label' => 'Crossed / open', 'type' => 'combobox', 'options' => Models\Cheque::CROSSINGS, 'required' => true, 'max' => 20, 'default' => 'Crossed'],
                'clearing_type' => ['label' => 'Clearing / online', 'type' => 'combobox', 'options' => Models\Cheque::CLEARING_TYPES, 'max' => 20],
                'party_person_id' => $ref('Party', 'people'), 'person_classification_id' => $ref('Khata', 'classifications', false),
                'received_on' => ['label' => 'Received / issued on', 'type' => 'date'], 'deposit_account_id' => $ref('Deposit into', 'bank-accounts', false), 'description' => ['label' => 'Description', 'type' => 'textarea', 'max' => 5000],
            ]),
            'cash-accounts' => $def('Cash accounts', Models\CashAccount::class, 'cash-accounts', 'CSA', [
                'name' => ['label' => 'Cash account name', 'required' => true, 'max' => 255], 'company_id' => $ref('Company', 'companies'), 'city_id' => $ref('City', 'cities', false),
                'currency' => ['label' => 'Currency', 'type' => 'combobox', 'options' => Models\CashAccount::CURRENCIES, 'required' => true, 'max' => 10, 'default' => 'PKR'],
                'opening_balance' => ['label' => 'Opening balance', 'type' => 'money'], 'notes' => ['label' => 'Notes', 'type' => 'textarea', 'max' => 5000], 'status' => $status,
            ]),
            'expense-categories' => $def('Expense categories', Models\ExpenseCategory::class, 'cash-accounts', 'EXC', ['name' => $name + ['unique' => true], 'status' => $status]),
            'cash-entries' => $def('Cash entries', Models\CashEntry::class, 'cash-entries', 'CSE', [
                'entry_date' => ['label' => 'Date', 'type' => 'date', 'required' => true], 'type' => ['label' => 'Entry type', 'type' => 'combobox', 'options' => Models\CashEntry::TYPES, 'required' => true, 'max' => 40],
                'cash_account_id' => $ref('Cash account', 'cash-accounts'), 'to_cash_account_id' => $ref('To cash account', 'cash-accounts', false),
                'person_id' => $ref('Person', 'people', false), 'person_bank_account_id' => $ref('Bank account', 'bank-accounts', false), 'expense_category_id' => $ref('Expense category', 'expense-categories', false),
                'amount' => ['label' => 'Amount', 'type' => 'money', 'required' => true], 'to_amount' => ['label' => 'Amount received', 'type' => 'money'], 'notes' => ['label' => 'Notes', 'type' => 'textarea', 'max' => 5000],
            ]),
        ]);
    }

    /** Adds the optional display sequence to every list whose records can be put in a chosen order. Left empty, a new record goes last. */
    private static function withDisplaySequence(array $definition): array
    {
        if (! isset($definition['fields']['display_sequence']) && in_array(HasDisplaySequence::class, class_uses($definition['model']), true)) {
            $definition['fields']['display_sequence'] = ['label' => 'Display sequence', 'type' => 'number', 'min' => 1];
        }

        return $definition;
    }

    public static function get(string $entity): array
    {
        return self::all()[$entity] ?? abort(404, 'Unknown resource.');
    }

    public static function modules(): array
    {
        return array_unique([...array_column(self::all(), 'module'), 'employee-details', 'documents', 'users', 'roles', 'audit', 'appearance', 'bank-statements', 'ledgers']);
    }

    /** The authorization rights every form has on top of its record actions. */
    public const AUTHORIZATION_ACTIONS = ['authorize_self', 'input_authorized', 'authorize_others'];

    /** What each right is called on screen. */
    public const ACTION_LABELS = [
        'view' => 'Can View', 'create' => 'Can Add', 'update' => 'Can Edit', 'delete' => 'Can Delete',
        'authorize_self' => 'Can Authorize Self Entry', 'input_authorized' => 'Can Input Authorized', 'authorize_others' => 'Can Be Authorizer for Another Inputter',
        'sensitive' => 'Can See Sensitive Values', 'revert' => 'Can Revert Changes',
    ];

    /**
     * The rights a module has, in display order.
     *
     * @return list<string>
     */
    public static function actions(string $module): array
    {
        return match ($module) {
            'audit' => ['view', 'sensitive', 'revert'],
            'roles' => ['view', 'create', 'update', 'delete'],
            'appearance' => ['view', 'update', ...self::AUTHORIZATION_ACTIONS],
            'bank-statements' => ['view', 'create', 'delete', ...self::AUTHORIZATION_ACTIONS],
            default => ['view', 'create', 'update', 'delete', ...self::AUTHORIZATION_ACTIONS],
        };
    }

    /**
     * Forms whose access can be managed per user from inside the form. User management and roles are excluded,
     * so those rights can only be given through a role.
     *
     * @return list<string>
     */
    public static function userManagedModules(): array
    {
        return array_values(array_diff(self::modules(), ['users', 'roles']));
    }

    public static function permissions(): array
    {
        $result = [];
        foreach (self::modules() as $module) {
            foreach (self::actions($module) as $action) {
                $result[] = "$module.$action";
            }
        }

        return $result;
    }
}
