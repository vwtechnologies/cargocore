# Persisted fields and screen mapping

Generated from EntityRegistry. Internal numeric IDs and immutable business codes are separate. All fields below have shared form controls in their module/detail panel.

| Screen | Field | Persistence | Control |
| --- | --- | --- | --- |
| Companies | Company Name | `companies.name` | text |
| Companies | Short name | `companies.short_name` | text |
| Companies | Type | `companies.type` | combobox |
| Companies | Parent Company | `companies.parent_company_id` | reference |
| Companies | Link to Parent | `companies.parent_link` | combobox |
| Companies | NTN | `companies.ntn` | text |
| Companies | STRN | `companies.strn` | text |
| Companies | WeBOC ID | `companies.weboc_id` | text |
| Companies | PSW ID | `companies.psw_id` | text |
| Companies | Address | `companies.address` | textarea |
| Companies | Contact number | `companies.contact_number` | text |
| Companies | Fax number | `companies.fax_number` | text |
| Companies | Website | `companies.website` | url |
| Companies | Status | `companies.status` | boolean |
| Companies | Default company | `companies.is_default` | boolean |
| Companies | Display sequence | `companies.display_sequence` | number |
| Companies | Generated business code | `companies.code` | Read-only header |
| Company Contact Numbers | Title | `company_contacts.title` | text |
| Company Contact Numbers | Number | `company_contacts.number` | text |
| Company Contact Numbers | Primary | `company_contacts.is_primary` | boolean |
| Company Contact Numbers | Status | `company_contacts.status` | boolean |
| Company Contact Numbers | Display sequence | `company_contacts.display_sequence` | number |
| Company Emails | Title | `company_emails.title` | text |
| Company Emails | Email | `company_emails.email` | email |
| Company Emails | Primary | `company_emails.is_primary` | boolean |
| Company Emails | Status | `company_emails.status` | boolean |
| Company Emails | Display sequence | `company_emails.display_sequence` | number |
| Company Addresses | Title | `company_addresses.title` | text |
| Company Addresses | Address Line 1 | `company_addresses.address_line_1` | text |
| Company Addresses | Address Line 2 | `company_addresses.address_line_2` | text |
| Company Addresses | Country | `company_addresses.country_id` | reference |
| Company Addresses | City | `company_addresses.city_id` | reference |
| Company Addresses | Postal Code | `company_addresses.postal_code` | text |
| Company Addresses | Primary | `company_addresses.is_primary` | boolean |
| Company Addresses | Status | `company_addresses.status` | boolean |
| Company Addresses | Display sequence | `company_addresses.display_sequence` | number |
| Owners / Representatives | Person | `company_owners.person_id` | reference |
| Owners / Representatives | Name | `company_owners.name` | text |
| Owners / Representatives | CNIC | `company_owners.cnic` | text |
| Owners / Representatives | Designation | `company_owners.designation` | text |
| Owners / Representatives | Ownership % | `company_owners.ownership_percentage` | money |
| Owners / Representatives | Status | `company_owners.status` | boolean |
| Owners / Representatives | Display sequence | `company_owners.display_sequence` | number |
| Countries | Name | `countries.name` | text |
| Countries | Short name | `countries.short_name` | text |
| Countries | Currency | `countries.currency` | text |
| Countries | Dial code | `countries.dial_code` | text |
| Countries | Display order | `countries.display_sequence` | number |
| Countries | Status | `countries.status` | boolean |
| Countries | Generated business code | `countries.code` | Read-only header |
| Cities | City code | `cities.code` | text |
| Cities | Name | `cities.name` | text |
| Cities | Short name 1 | `cities.short_name_1` | text |
| Cities | Short name 2 | `cities.short_name_2` | text |
| Cities | Status | `cities.status` | boolean |
| Cities | Display sequence | `cities.display_sequence` | number |
| Cities | Generated business code | `cities.code` | Read-only header |
| Banks | Name | `banks.name` | text |
| Banks | Short name | `banks.short_name` | text |
| Banks | Bank code | `banks.bank_code` | text |
| Banks | SWIFT code | `banks.swift_code` | text |
| Banks | Country | `banks.country_id` | reference |
| Banks | UAN | `banks.uan` | text |
| Banks | Help line | `banks.help_line` | text |
| Banks | Contact number | `banks.contact_number` | text |
| Banks | E-Bank | `banks.e_bank` | text |
| Banks | Main website | `banks.website` | url |
| Banks | Internet banking URL | `banks.internet_banking_url` | url |
| Banks | Corporate banking portal URL | `banks.corporate_banking_url` | url |
| Banks | Address | `banks.address` | textarea |
| Banks | Centralized trade hub | `banks.trade_hub_name` | text |
| Banks | Trade hub contact | `banks.trade_hub_contact` | text |
| Banks | Trade hub email | `banks.trade_hub_email` | email |
| Banks | Trade hub address | `banks.trade_hub_address` | textarea |
| Banks | Status | `banks.status` | boolean |
| Banks | Display sequence | `banks.display_sequence` | number |
| Banks | Generated business code | `banks.code` | Read-only header |
| Branches | Name | `bank_branches.name` | text |
| Branches | Country | `Derived through bank_branches → cities → countries / banks` | reference |
| Branches | City | `bank_branches.city_id` | reference |
| Branches | Branch code | `bank_branches.branch_code` | text |
| Branches | NIFT code | `bank_branches.nift_code` | text |
| Branches | Address | `bank_branches.address` | textarea |
| Branches | Branch email | `bank_branches.email` | email |
| Branches | Branch portal URL | `bank_branches.portal_url` | url |
| Branches | Status | `bank_branches.status` | boolean |
| Branches | Display sequence | `bank_branches.display_sequence` | number |
| Branches | Generated business code | `bank_branches.code` | Read-only header |
| Branch Contact Numbers | Title | `bank_branch_contacts.title` | text |
| Branch Contact Numbers | Number | `bank_branch_contacts.number` | text |
| Branch Contact Numbers | Primary | `bank_branch_contacts.is_primary` | boolean |
| Branch Contact Numbers | Status | `bank_branch_contacts.status` | boolean |
| Branch Contact Numbers | Display sequence | `bank_branch_contacts.display_sequence` | number |
| Bank officers | Person | `bank_officers.person_id` | reference |
| Bank officers | Branch | `bank_officers.bank_branch_id` | reference |
| Bank officers | Officer designation | `bank_officers.designation` | text |
| Bank officers | Contact number | `bank_officers.contact_number` | text |
| Bank officers | Contact number 2 | `bank_officers.contact_number_2` | text |
| Bank officers | Contact number 3 | `bank_officers.contact_number_3` | text |
| Bank officers | Email address | `bank_officers.email` | email |
| Bank officers | Status | `bank_officers.status` | boolean |
| Bank officers | Display sequence | `bank_officers.display_sequence` | number |
| Employee types | Name | `employee_types.name` | text |
| Employee types | Status | `employee_types.status` | boolean |
| Employee types | Display sequence | `employee_types.display_sequence` | number |
| Employee types | Generated business code | `employee_types.code` | Backend only (not displayed) |
| Business roles | Name | `business_types.name` | text |
| Business roles | Status | `business_types.status` | boolean |
| Business roles | Display sequence | `business_types.display_sequence` | number |
| Business roles | Generated business code | `business_types.code` | Read-only header |
| Marka | Marka code | `markas.code` | text |
| Marka | Marka description | `markas.description` | textarea |
| Marka | Status | `markas.status` | boolean |
| Marka | Display sequence | `markas.display_sequence` | number |
| Items | Item name | `items.name` | text |
| Items | Item description | `items.description` | textarea |
| Items | Status | `items.status` | boolean |
| Items | Display sequence | `items.display_sequence` | number |
| Items | Generated business code | `items.code` | Read-only header |
| Sub-items | Sub-item name | `sub_items.name` | text |
| Sub-items | Sub-item description | `sub_items.description` | textarea |
| Sub-items | Carry rate | `sub_items.carry_rate` | money |
| Sub-items | Mall rate | `sub_items.mall_rate` | money |
| Sub-items | Status | `sub_items.status` | boolean |
| Sub-items | Display sequence | `sub_items.display_sequence` | number |
| Sub-items | Generated business code | `sub_items.code` | Read-only header |
| Godowns | Godown name | `godowns.name` | text |
| Godowns | Country | `Derived through bank_branches → cities → countries / banks` | reference |
| Godowns | City | `godowns.city_id` | reference |
| Godowns | Godown address | `godowns.address` | textarea |
| Godowns | Status | `godowns.status` | boolean |
| Godowns | Display sequence | `godowns.display_sequence` | number |
| Godowns | Generated business code | `godowns.code` | Read-only header |
| Ports | Port name | `ports.name` | text |
| Ports | From country | `ports.country_id` | reference |
| Ports | To country | `ports.other_country_id` | reference |
| Ports | Port city | `ports.city_id` | reference |
| Ports | Closest godown | `ports.godown_id` | reference |
| Ports | Goods come by | `ports.transport_modes` | list |
| Ports | Status | `ports.status` | boolean |
| Ports | Display sequence | `ports.display_sequence` | number |
| Ports | Generated business code | `ports.code` | Read-only header |
| Trade Parties | Company | `trade_parties.company_id` | reference |
| Trade Parties | Party type | `trade_parties.party_types` | list |
| Trade Parties | Status | `trade_parties.status` | boolean |
| Trade Parties | Display sequence | `trade_parties.display_sequence` | number |
| Trade Parties | Generated business code | `trade_parties.code` | Read-only header |
| People | Full name | `people.name` | text |
| People | Father / husband name | `people.father_husband_name` | text |
| People | Mother name | `people.mother_name` | text |
| People | CNIC | `people.cnic` | text |
| People | Passport number | `people.passport_number` | text |
| People | Date of birth | `people.date_of_birth` | date |
| People | Gender | `people.gender` | combobox |
| People | NTN | `people.ntn` | text |
| People | STRN | `people.strn` | text |
| People | Place (city) | `people.city_id` | reference |
| People | Joining date | `people.joining_date` | date |
| People | Place | `people.place` | text |
| People | Comments | `people.comments` | textarea |
| People | Status | `people.status` | boolean |
| People | Employee | `people.is_employee` | boolean |
| People | Display sequence | `people.display_sequence` | number |
| People | Generated business code | `people.code` | Read-only header |
| Contacts | Label | `person_contacts.label` | text |
| Contacts | Address | `person_contacts.address` | textarea |
| Contacts | Phone number | `person_contacts.phone` | text |
| Contacts | Mobile number | `person_contacts.mobile` | text |
| Contacts | Other number | `person_contacts.other_number` | text |
| Contacts | Email address | `person_contacts.email` | email |
| Contacts | Status | `person_contacts.status` | boolean |
| Contacts | Display sequence | `person_contacts.display_sequence` | number |
| Markas | Marka code | `person_markas.marka_id` | reference |
| Markas | Status | `person_markas.status` | boolean |
| Markas | Display sequence | `person_markas.display_sequence` | number |
| Bank accounts | Country | `Derived through bank_branches → cities → countries / banks` | reference |
| Bank accounts | City | `Derived through bank_branches → cities → countries / banks` | reference |
| Bank accounts | Bank | `Derived through bank_branches → cities → countries / banks` | reference |
| Bank accounts | Branch | `person_bank_accounts.bank_branch_id` | reference |
| Bank accounts | Account number | `person_bank_accounts.account_number` | text |
| Bank accounts | IBAN | `person_bank_accounts.iban` | text |
| Bank accounts | Account title | `person_bank_accounts.account_title` | text |
| Bank accounts | Short title | `person_bank_accounts.short_title` | text |
| Bank accounts | Account held as | `person_bank_accounts.held_as` | combobox |
| Bank accounts | Second linked person | `person_bank_accounts.second_person_id` | reference |
| Bank accounts | Third linked person | `person_bank_accounts.third_person_id` | reference |
| Bank accounts | Account holder name | `person_bank_accounts.account_holder_name` | text |
| Bank accounts | Account holder CNIC / NIC | `person_bank_accounts.account_holder_cnic` | text |
| Bank accounts | Account NTN | `person_bank_accounts.account_ntn` | text |
| Bank accounts | Account holder father name | `person_bank_accounts.father_name` | text |
| Bank accounts | Account holder mother name | `person_bank_accounts.mother_name` | text |
| Bank accounts | Account holder signatory name | `person_bank_accounts.authorized_signatory_name` | text |
| Bank accounts | Account holder signatory CNIC | `person_bank_accounts.authorized_signatory_cnic` | text |
| Bank accounts | Account holder signatory type | `person_bank_accounts.authorized_signatory_type` | combobox |
| Bank accounts | Account holder signatory 2 name | `person_bank_accounts.second_signatory_name` | text |
| Bank accounts | Account holder signatory 2 CNIC | `person_bank_accounts.second_signatory_cnic` | text |
| Bank accounts | Account holder signatory 2 type | `person_bank_accounts.second_signatory_type` | combobox |
| Bank accounts | Account holder signatory 3 name | `person_bank_accounts.third_signatory_name` | text |
| Bank accounts | Account holder signatory 3 CNIC | `person_bank_accounts.third_signatory_cnic` | text |
| Bank accounts | Account holder signatory 3 type | `person_bank_accounts.third_signatory_type` | combobox |
| Bank accounts | Signing rule | `person_bank_accounts.signing_rule` | combobox |
| Bank accounts | Account address | `person_bank_accounts.address` | textarea |
| Bank accounts | Mobile number 1 | `person_bank_accounts.mobile_number` | text |
| Bank accounts | Mobile number 2 | `person_bank_accounts.mobile_number_2` | text |
| Bank accounts | Contact number 1 | `person_bank_accounts.contact_number_1` | text |
| Bank accounts | Contact number 2 | `person_bank_accounts.contact_number_2` | text |
| Bank accounts | Contact number 3 | `person_bank_accounts.contact_number_3` | text |
| Bank accounts | Account email address | `person_bank_accounts.account_email` | email |
| Bank accounts | Account opening date | `person_bank_accounts.account_opening_date` | date |
| Bank accounts | SMS number 1 | `person_bank_accounts.sms_number_1` | text |
| Bank accounts | SMS 1 with balance | `person_bank_accounts.sms_number_1_with_balance` | boolean |
| Bank accounts | SMS number 2 | `person_bank_accounts.sms_number_2` | text |
| Bank accounts | SMS 2 with balance | `person_bank_accounts.sms_number_2_with_balance` | boolean |
| Bank accounts | Internet banking link 1 | `person_bank_accounts.internet_banking_link_1` | url |
| Bank accounts | Internet banking link 2 | `person_bank_accounts.internet_banking_link_2` | url |
| Bank accounts | Internet banking link 3 | `person_bank_accounts.internet_banking_link_3` | url |
| Bank accounts | Login username | `person_bank_accounts.internet_banking_username` | text |
| Bank accounts | Internet banking | `person_bank_accounts.internet_banking_status` | combobox |
| Bank accounts | Internet banking type | `person_bank_accounts.internet_banking_types` | list |
| Bank accounts | Email statement period | `person_bank_accounts.email_statement_periods` | list |
| Bank accounts | SMS alert | `person_bank_accounts.sms_alert` | combobox |
| Bank accounts | Account type | `person_bank_accounts.account_type` | combobox |
| Bank accounts | A/C currency | `person_bank_accounts.currency` | combobox |
| Bank accounts | Cheque | `person_bank_accounts.is_cheque` | boolean |
| Bank accounts | Beneficiary | `person_bank_accounts.is_beneficiary` | boolean |
| Bank accounts | Employee | `person_bank_accounts.is_employee` | boolean |
| Bank accounts | Company | `person_bank_accounts.is_company` | boolean |
| Bank accounts | Our account | `person_bank_accounts.is_our_account` | boolean |
| Bank accounts | Other | `person_bank_accounts.is_other` | boolean |
| Bank accounts | Legal Account Company | `person_bank_accounts.company_id` | reference |
| Bank accounts | Company Address | `person_bank_accounts.company_address_id` | reference |
| Bank accounts | Opening balance date | `person_bank_accounts.opening_balance_date` | date |
| Bank accounts | Opening balance | `person_bank_accounts.opening_balance` | money |
| Bank accounts | Status | `person_bank_accounts.status` | boolean |
| Bank accounts | Display sequence | `person_bank_accounts.display_sequence` | number |
| Bank accounts | Linked person | `person_bank_accounts.person_id` | reference |
| Bank accounts | Country | `Derived through bank_branches → cities → countries / banks` | reference |
| Bank accounts | City | `Derived through bank_branches → cities → countries / banks` | reference |
| Bank accounts | Bank | `Derived through bank_branches → cities → countries / banks` | reference |
| Bank accounts | Branch | `person_bank_accounts.bank_branch_id` | reference |
| Bank accounts | Account number | `person_bank_accounts.account_number` | text |
| Bank accounts | IBAN | `person_bank_accounts.iban` | text |
| Bank accounts | Account title | `person_bank_accounts.account_title` | text |
| Bank accounts | Short title | `person_bank_accounts.short_title` | text |
| Bank accounts | Account held as | `person_bank_accounts.held_as` | combobox |
| Bank accounts | Second linked person | `person_bank_accounts.second_person_id` | reference |
| Bank accounts | Third linked person | `person_bank_accounts.third_person_id` | reference |
| Bank accounts | Account holder name | `person_bank_accounts.account_holder_name` | text |
| Bank accounts | Account holder CNIC / NIC | `person_bank_accounts.account_holder_cnic` | text |
| Bank accounts | Account NTN | `person_bank_accounts.account_ntn` | text |
| Bank accounts | Account holder father name | `person_bank_accounts.father_name` | text |
| Bank accounts | Account holder mother name | `person_bank_accounts.mother_name` | text |
| Bank accounts | Account holder signatory name | `person_bank_accounts.authorized_signatory_name` | text |
| Bank accounts | Account holder signatory CNIC | `person_bank_accounts.authorized_signatory_cnic` | text |
| Bank accounts | Account holder signatory type | `person_bank_accounts.authorized_signatory_type` | combobox |
| Bank accounts | Account holder signatory 2 name | `person_bank_accounts.second_signatory_name` | text |
| Bank accounts | Account holder signatory 2 CNIC | `person_bank_accounts.second_signatory_cnic` | text |
| Bank accounts | Account holder signatory 2 type | `person_bank_accounts.second_signatory_type` | combobox |
| Bank accounts | Account holder signatory 3 name | `person_bank_accounts.third_signatory_name` | text |
| Bank accounts | Account holder signatory 3 CNIC | `person_bank_accounts.third_signatory_cnic` | text |
| Bank accounts | Account holder signatory 3 type | `person_bank_accounts.third_signatory_type` | combobox |
| Bank accounts | Signing rule | `person_bank_accounts.signing_rule` | combobox |
| Bank accounts | Account address | `person_bank_accounts.address` | textarea |
| Bank accounts | Mobile number 1 | `person_bank_accounts.mobile_number` | text |
| Bank accounts | Mobile number 2 | `person_bank_accounts.mobile_number_2` | text |
| Bank accounts | Contact number 1 | `person_bank_accounts.contact_number_1` | text |
| Bank accounts | Contact number 2 | `person_bank_accounts.contact_number_2` | text |
| Bank accounts | Contact number 3 | `person_bank_accounts.contact_number_3` | text |
| Bank accounts | Account email address | `person_bank_accounts.account_email` | email |
| Bank accounts | Account opening date | `person_bank_accounts.account_opening_date` | date |
| Bank accounts | SMS number 1 | `person_bank_accounts.sms_number_1` | text |
| Bank accounts | SMS 1 with balance | `person_bank_accounts.sms_number_1_with_balance` | boolean |
| Bank accounts | SMS number 2 | `person_bank_accounts.sms_number_2` | text |
| Bank accounts | SMS 2 with balance | `person_bank_accounts.sms_number_2_with_balance` | boolean |
| Bank accounts | Internet banking link 1 | `person_bank_accounts.internet_banking_link_1` | url |
| Bank accounts | Internet banking link 2 | `person_bank_accounts.internet_banking_link_2` | url |
| Bank accounts | Internet banking link 3 | `person_bank_accounts.internet_banking_link_3` | url |
| Bank accounts | Login username | `person_bank_accounts.internet_banking_username` | text |
| Bank accounts | Internet banking | `person_bank_accounts.internet_banking_status` | combobox |
| Bank accounts | Internet banking type | `person_bank_accounts.internet_banking_types` | list |
| Bank accounts | Email statement period | `person_bank_accounts.email_statement_periods` | list |
| Bank accounts | SMS alert | `person_bank_accounts.sms_alert` | combobox |
| Bank accounts | Account type | `person_bank_accounts.account_type` | combobox |
| Bank accounts | A/C currency | `person_bank_accounts.currency` | combobox |
| Bank accounts | Cheque | `person_bank_accounts.is_cheque` | boolean |
| Bank accounts | Beneficiary | `person_bank_accounts.is_beneficiary` | boolean |
| Bank accounts | Employee | `person_bank_accounts.is_employee` | boolean |
| Bank accounts | Company | `person_bank_accounts.is_company` | boolean |
| Bank accounts | Our account | `person_bank_accounts.is_our_account` | boolean |
| Bank accounts | Other | `person_bank_accounts.is_other` | boolean |
| Bank accounts | Legal Account Company | `person_bank_accounts.company_id` | reference |
| Bank accounts | Company Address | `person_bank_accounts.company_address_id` | reference |
| Bank accounts | Opening balance date | `person_bank_accounts.opening_balance_date` | date |
| Bank accounts | Opening balance | `person_bank_accounts.opening_balance` | money |
| Bank accounts | Status | `person_bank_accounts.status` | boolean |
| Bank accounts | Display sequence | `person_bank_accounts.display_sequence` | number |
| Company associations | Company | `person_companies.company_id` | reference |
| Company associations | Status | `person_companies.status` | boolean |
| Company associations | Display sequence | `person_companies.display_sequence` | number |
| Business role assignments | Business role | `person_classifications.business_type_id` | reference |
| Business role assignments | Opening amount (PKR) | `person_classifications.opening_balance` | money |
| Business role assignments | Status | `person_classifications.status` | boolean |
| Business role assignments | Display sequence | `person_classifications.display_sequence` | number |
| Cheques | Received or issued | `cheques.direction` | combobox |
| Cheques | Country | `cheques.country_id` | reference |
| Cheques | Bank name | `cheques.bank_id` | reference |
| Cheques | Branch | `cheques.bank_branch_id` | reference |
| Cheques | Cheque account | `cheques.person_bank_account_id` | reference |
| Cheques | Account title | `cheques.account_title` | text |
| Cheques | Account number | `cheques.account_number` | text |
| Cheques | Cheque number | `cheques.cheque_number` | text |
| Cheques | Cheque amount | `cheques.amount` | money |
| Cheques | Cheque date | `cheques.cheque_date` | date |
| Cheques | Crossed / open | `cheques.crossing` | combobox |
| Cheques | Clearing / online | `cheques.clearing_type` | combobox |
| Cheques | Party | `cheques.party_person_id` | reference |
| Cheques | Khata | `cheques.person_classification_id` | reference |
| Cheques | Received / issued on | `cheques.received_on` | date |
| Cheques | Deposit into | `cheques.deposit_account_id` | reference |
| Cheques | Description | `cheques.description` | textarea |
| Cheques | Display sequence | `cheques.display_sequence` | number |
| Cheques | Generated business code | `cheques.code` | Read-only header |
| Cash accounts | Cash account name | `cash_accounts.name` | text |
| Cash accounts | Company | `cash_accounts.company_id` | reference |
| Cash accounts | City | `cash_accounts.city_id` | reference |
| Cash accounts | Currency | `cash_accounts.currency` | combobox |
| Cash accounts | Opening balance | `cash_accounts.opening_balance` | money |
| Cash accounts | Notes | `cash_accounts.notes` | textarea |
| Cash accounts | Status | `cash_accounts.status` | boolean |
| Cash accounts | Display sequence | `cash_accounts.display_sequence` | number |
| Cash accounts | Generated business code | `cash_accounts.code` | Read-only header |
| Expense categories | Name | `expense_categories.name` | text |
| Expense categories | Status | `expense_categories.status` | boolean |
| Expense categories | Generated business code | `expense_categories.code` | Read-only header |
| Cash entries | Date | `cash_entries.entry_date` | date |
| Cash entries | Entry type | `cash_entries.type` | combobox |
| Cash entries | Cash account | `cash_entries.cash_account_id` | reference |
| Cash entries | To cash account | `cash_entries.to_cash_account_id` | reference |
| Cash entries | Person | `cash_entries.person_id` | reference |
| Cash entries | Bank account | `cash_entries.person_bank_account_id` | reference |
| Cash entries | Expense category | `cash_entries.expense_category_id` | reference |
| Cash entries | Amount | `cash_entries.amount` | money |
| Cash entries | Amount received | `cash_entries.to_amount` | money |
| Cash entries | Notes | `cash_entries.notes` | textarea |
| Cash entries | Generated business code | `cash_entries.code` | Read-only header |

Additional dedicated sections: employee_profiles.salary (PKR), employee_profile_type (multiple employee types); documents (kind, document_type, document_number, expires_on, private file metadata) for profile/signature/identification upload/view/replace; users (username, password hash, role, active status, person link), company_user and permission_role. These fields are exposed through dedicated person/administration screens. Officer name comes from the selected person's name; account country/city/bank come from its branch. Marka codes are shared masters; person_markas links multiple codes to each person without duplicating master records.
