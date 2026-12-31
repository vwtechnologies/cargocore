<?php

namespace App\Modules\Shared;

use App\Models\Bank;
use App\Models\BankBranch;
use App\Models\CashAccount;
use App\Models\CashEntry;
use App\Models\City;
use App\Models\Company;
use App\Models\Country;
use App\Models\Godown;
use App\Models\Item;
use App\Models\Person;
use App\Models\PersonBankAccount;
use App\Models\Port;
use App\Models\SubItem;
use App\Models\TradeParty;
use App\Models\User;
use App\Modules\Access\FieldAccess;
use App\Modules\Ledgers\Vouchers;
use Closure;
use DateTimeInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

/**
 * CSV exports of the master lists: which permission each needs, its columns, and the rows it writes.
 *
 * Countries export one row per city and banks one row per branch, with the parent's columns repeated,
 * so a parent without children still appears once with the child columns left blank.
 */
class RecordExport
{
    /** Lists that can be exported, in the order they appear in the menu. */
    public const ENTITIES = ['companies', 'countries', 'banks', 'bank-accounts', 'employee-types', 'business-types', 'markas', 'people', 'items', 'godowns', 'ports', 'trade-parties', 'cash-accounts', 'expense-categories', 'cash-entries'];

    /**
     * @return array{modules: list<string>, filename: string, headings: list<string>, columns: list<list<string>>, query: Builder, rows: Closure(Model): iterable<list<mixed>>}
     */
    public static function definition(string $entity): array
    {
        return match ($entity) {
            'companies' => self::companies(),
            'countries' => self::countries(),
            'banks' => self::banks(),
            'bank-accounts' => self::bankAccounts(),
            'employee-types' => self::named('employee-types', 'employee-types', 'Employee Type'),
            'business-types' => self::named('business-types', 'business-roles', 'Business Role'),
            'markas' => self::markas(),
            'people' => self::people(),
            'items' => self::items(),
            'godowns' => self::godowns(),
            'ports' => self::ports(),
            'trade-parties' => self::tradeParties(),
            'cash-accounts' => self::cashAccounts(),
            'expense-categories' => self::named('expense-categories', 'expense-categories', 'Expense Category'),
            'cash-entries' => self::cashEntries(),
            default => abort(404, 'This list cannot be exported.'),
        };
    }

    /** One CSV cell: dates as dd/mm/yyyy, booleans as Yes / No, and text that a spreadsheet would run as a formula made inert (phone numbers and amounts are left as they are). */
    public static function cell(mixed $value): string
    {
        if ($value === null) {
            return '';
        }
        if (is_bool($value)) {
            return $value ? 'Yes' : 'No';
        }
        if ($value instanceof DateTimeInterface) {
            return $value->format('d/m/Y');
        }
        $text = (string) $value;
        $isPhoneOrNumber = preg_match('/^[+-]?[\d\s().\/-]+$/', $text) === 1;
        if ($text !== '' && in_array($text[0], ['=', '+', '-', '@', "\t", "\r"], true) && ! $isPhoneOrNumber) {
            return "'".$text;
        }

        return $text;
    }

    /**
     * The export's columns the user may see: a column is left out when any field it shows is hidden for them.
     *
     * @param  array{headings: list<string>, columns: list<list<string>>}  $definition
     * @return list<int> the positions of the visible columns
     */
    public static function visibleColumns(array $definition, ?User $user): array
    {
        $visible = [];
        foreach ($definition['columns'] as $index => $fields) {
            $hidden = array_filter($fields, function (string $field) use ($user): bool {
                [$entity, $key] = explode('.', $field, 2);

                return FieldAccess::access($user, $entity, $key) === FieldAccess::HIDDEN;
            });
            if ($hidden === []) {
                $visible[] = $index;
            }
        }

        return $visible;
    }

    /**
     * @param  list<list<string>>  $columns
     * @return list<list<string>>
     */
    private static function prefixed(string $entity, array $columns): array
    {
        return array_map(fn (array $fields): array => array_map(fn (string $field): string => "$entity.$field", $fields), $columns);
    }

    /** A CNIC with its dashes, as it is shown on screen. */
    private static function cnic(?string $cnic): ?string
    {
        return $cnic === null ? null : preg_replace('/^(\d{5})(\d{7})(\d)$/', '$1-$2-$3', $cnic);
    }

    private static function status(Model $record, string $key = 'status'): string
    {
        return $record->getAttribute($key) ? 'Active' : 'Inactive';
    }

    /** @return array{modules: list<string>, filename: string, headings: list<string>, columns: list<list<string>>, query: Builder, rows: Closure(Model): iterable<list<mixed>>} */
    private static function companies(): array
    {
        $primary = fn ($query) => $query->where('status', true)->orderByDesc('is_primary')->orderBy('id');

        return [
            'modules' => ['companies'],
            'filename' => 'companies',
            'headings' => ['Code', 'Company Name', 'Short Name', 'Type', 'Parent Company', 'NTN', 'STRN', 'WeBOC ID', 'PSW ID', 'Primary Contact', 'Primary Email', 'Primary Address', 'Website', 'Default Company', 'Status'],
            'columns' => [[], ['companies.name'], ['companies.short_name'], ['companies.type'], ['companies.parent_company_id'], ['companies.ntn'], ['companies.strn'], ['companies.weboc_id'], ['companies.psw_id'], ['company-contacts.number', 'companies.contact_number'], ['company-emails.email'], ['company-addresses.address_line_1', 'company-addresses.address_line_2', 'companies.address'], ['companies.website'], ['companies.is_default'], ['companies.status']],
            'query' => Company::query()->with(['parentCompany:id,name', 'contacts' => $primary, 'emails' => $primary, 'addresses' => $primary])->orderBy('name')->orderBy('id'),
            'rows' => fn (Company $company): array => [[
                $company->code, $company->name, $company->short_name, $company->type, $company->parentCompany?->name, $company->ntn, $company->strn, $company->weboc_id, $company->psw_id,
                $company->contacts->first()?->number ?? $company->contact_number,
                $company->emails->first()?->email,
                ($address = $company->addresses->first()) ? trim($address->address_line_1.' '.$address->address_line_2) : $company->address,
                $company->website, (bool) $company->is_default, self::status($company),
            ]],
        ];
    }

    /** @return array{modules: list<string>, filename: string, headings: list<string>, columns: list<list<string>>, query: Builder, rows: Closure(Model): iterable<list<mixed>>} */
    private static function countries(): array
    {
        return [
            'modules' => ['geography'],
            'filename' => 'countries-and-cities',
            'headings' => ['Country Code', 'Country', 'Short Name', 'Currency', 'Dial Code', 'Display Order', 'Country Status', 'City Code', 'City', 'City Short Name 1', 'City Short Name 2', 'City Status'],
            'columns' => [[], ['countries.name'], ['countries.short_name'], ['countries.currency'], ['countries.dial_code'], ['countries.display_sequence'], ['countries.status'], ['cities.code'], ['cities.name'], ['cities.short_name_1'], ['cities.short_name_2'], ['cities.status']],
            'query' => Country::query()->with(['cities' => fn ($query) => $query->orderBy('name')->orderBy('id')])->orderBy('display_sequence')->orderBy('name')->orderBy('id'),
            'rows' => function (Country $country): iterable {
                $parent = [$country->code, $country->name, $country->short_name, $country->currency, $country->dial_code, $country->display_sequence, self::status($country)];
                if ($country->cities->isEmpty()) {
                    yield [...$parent, null, null, null, null, null];
                }
                foreach ($country->cities as $city) {
                    /** @var City $city */
                    yield [...$parent, $city->code, $city->name, $city->short_name_1, $city->short_name_2, self::status($city)];
                }
            },
        ];
    }

    /** @return array{modules: list<string>, filename: string, headings: list<string>, columns: list<list<string>>, query: Builder, rows: Closure(Model): iterable<list<mixed>>} */
    private static function banks(): array
    {
        return [
            'modules' => ['banks'],
            'filename' => 'banks-and-branches',
            'headings' => ['Bank Code', 'Bank Name', 'Short Name', 'Bank Number', 'SWIFT Code', 'Country', 'UAN', 'Helpline', 'Contact Number', 'Main Website', 'Bank Status', 'Branch Code', 'Branch Name', 'City', 'Branch Number', 'NIFT Code', 'Branch Email', 'Branch Portal URL', 'Branch Address', 'Branch Status'],
            'columns' => [[], ['banks.name'], ['banks.short_name'], ['banks.bank_code'], ['banks.swift_code'], ['banks.country_id'], ['banks.uan'], ['banks.help_line'], ['banks.contact_number'], ['banks.website'], ['banks.status'], [], ['branches.name'], ['branches.city_id'], ['branches.branch_code'], ['branches.nift_code'], ['branches.email'], ['branches.portal_url'], ['branches.address'], ['branches.status']],
            'query' => Bank::query()->with(['country:id,name', 'branches' => fn ($query) => $query->with('city:id,name')->orderBy('name')->orderBy('id')])->orderBy('name')->orderBy('id'),
            'rows' => function (Bank $bank): iterable {
                $parent = [$bank->code, $bank->name, $bank->short_name, $bank->bank_code, $bank->swift_code, $bank->country?->name, $bank->uan, $bank->help_line, $bank->contact_number, $bank->website, self::status($bank)];
                if ($bank->branches->isEmpty()) {
                    yield [...$parent, null, null, null, null, null, null, null, null, null];
                }
                foreach ($bank->branches as $branch) {
                    /** @var BankBranch $branch */
                    yield [...$parent, $branch->code, $branch->name, $branch->city?->name, $branch->branch_code, $branch->nift_code, $branch->email, $branch->portal_url, $branch->address, self::status($branch)];
                }
            },
        ];
    }

    /** @return array{modules: list<string>, filename: string, headings: list<string>, columns: list<list<string>>, query: Builder, rows: Closure(Model): iterable<list<mixed>>} */
    private static function bankAccounts(): array
    {
        $categories = ['is_our_account' => 'Our Account', 'is_cheque' => 'Cheque', 'is_beneficiary' => 'Beneficiary', 'is_employee' => 'Employee', 'is_company' => 'Company', 'is_other' => 'Other'];

        return [
            'modules' => ['person-accounts'],
            'filename' => 'bank-accounts',
            'headings' => ['Account Title', 'Short Title', 'Account Number', 'IBAN', 'Account Type', 'A/C Currency', 'Bank', 'Branch', 'City', 'Country', 'Categories', 'Account Held As', 'Linked Person', 'Second Linked Person', 'Third Linked Person', 'Legal Account Company', 'Account Holder Name', 'Account Holder CNIC / NIC', 'Account NTN', 'Account Holder Father Name', 'Account Holder Mother Name', 'Account Holder Signatory Name', 'Account Holder Signatory CNIC', 'Account Holder Signatory Type', 'Account Holder Signatory 2 Name', 'Account Holder Signatory 2 CNIC', 'Account Holder Signatory 2 Type', 'Account Holder Signatory 3 Name', 'Account Holder Signatory 3 CNIC', 'Account Holder Signatory 3 Type', 'Signing Rule', 'Account Address', 'Account Mobile Number', 'Opening Balance Date', 'Opening Balance', 'Status'],
            'columns' => self::prefixed('bank-accounts', [['account_title'], ['short_title'], ['account_number'], ['iban'], ['account_type'], ['currency'], ['bank_branch_id'], ['bank_branch_id'], ['bank_branch_id'], ['bank_branch_id'], array_keys($categories), ['held_as'], ['person_id'], ['second_person_id'], ['third_person_id'], ['company_id'], ['account_holder_name'], ['account_holder_cnic'], ['account_ntn'], ['father_name'], ['mother_name'], ['authorized_signatory_name'], ['authorized_signatory_cnic'], ['authorized_signatory_type'], ['second_signatory_name'], ['second_signatory_cnic'], ['second_signatory_type'], ['third_signatory_name'], ['third_signatory_cnic'], ['third_signatory_type'], ['signing_rule'], ['address'], ['mobile_number'], ['opening_balance_date'], ['opening_balance'], ['status']]),
            'query' => PersonBankAccount::query()->with(['branch.bank:id,name', 'branch.city.country:id,name', 'person:id,name', 'secondPerson:id,name', 'thirdPerson:id,name', 'company:id,name'])->orderBy('account_title')->orderBy('id'),
            'rows' => fn (PersonBankAccount $account): array => [[
                $account->account_title, $account->short_title, $account->account_number, $account->iban, $account->account_type, $account->currency,
                $account->branch?->bank?->name, $account->branch?->name, $account->branch?->city?->name, $account->branch?->city?->country?->name,
                implode(', ', array_values(array_filter($categories, fn (string $label, string $flag): bool => (bool) $account->getAttribute($flag), ARRAY_FILTER_USE_BOTH))),
                $account->held_as, $account->person?->name, $account->secondPerson?->name, $account->thirdPerson?->name, $account->company?->name, $account->account_holder_name, self::cnic($account->account_holder_cnic), $account->account_ntn, $account->father_name, $account->mother_name, $account->authorized_signatory_name, self::cnic($account->authorized_signatory_cnic), $account->authorized_signatory_type, $account->second_signatory_name, self::cnic($account->second_signatory_cnic), $account->second_signatory_type, $account->third_signatory_name, self::cnic($account->third_signatory_cnic), $account->third_signatory_type, $account->signing_rule, $account->address, $account->mobile_number,
                $account->opening_balance_date, $account->opening_balance, self::status($account),
            ]],
        ];
    }

    /** @return array{modules: list<string>, filename: string, headings: list<string>, columns: list<list<string>>, query: Builder, rows: Closure(Model): iterable<list<mixed>>} */
    private static function named(string $entity, string $filename, string $label): array
    {
        return [
            'modules' => [EntityRegistry::get($entity)['module']],
            'filename' => $filename,
            'headings' => ['Code', $label, 'Status'],
            'columns' => [[], ["$entity.name"], ["$entity.status"]],
            'query' => EntityRegistry::get($entity)['model']::query()->orderBy('name')->orderBy('id'),
            'rows' => fn (Model $record): array => [[$record->getAttribute('code'), $record->getAttribute('name'), self::status($record)]],
        ];
    }

    /** @return array{modules: list<string>, filename: string, headings: list<string>, columns: list<list<string>>, query: Builder, rows: Closure(Model): iterable<list<mixed>>} */
    private static function markas(): array
    {
        return [
            'modules' => ['markas'],
            'filename' => 'markas',
            'headings' => ['Marka Code', 'Marka Description', 'Status'],
            'columns' => [['markas.code'], ['markas.description'], ['markas.status']],
            'query' => EntityRegistry::get('markas')['model']::query()->orderBy('code')->orderBy('id'),
            'rows' => fn (Model $marka): array => [[$marka->getAttribute('code'), $marka->getAttribute('description'), self::status($marka)]],
        ];
    }

    /** @return array{modules: list<string>, filename: string, headings: list<string>, columns: list<list<string>>, query: Builder, rows: Closure(Model): iterable<list<mixed>>} */
    private static function items(): array
    {
        return [
            'modules' => ['items'],
            'filename' => 'items',
            'headings' => ['Item Code', 'Item Name', 'Item Description', 'Status', 'Sub-item Code', 'Sub-item Name', 'Sub-item Description', 'Sub-item Status'],
            'columns' => [[], ['items.name'], ['items.description'], ['items.status'], [], ['sub-items.name'], ['sub-items.description'], ['sub-items.status']],
            'query' => Item::query()->with(['subItems' => fn ($query) => $query->orderBy('name')->orderBy('id')])->orderBy('name')->orderBy('id'),
            'rows' => function (Item $item): iterable {
                $parent = [$item->code, $item->name, $item->description, self::status($item)];
                if ($item->subItems->isEmpty()) {
                    yield [...$parent, null, null, null, null];
                }
                foreach ($item->subItems as $subItem) {
                    /** @var SubItem $subItem */
                    yield [...$parent, $subItem->code, $subItem->name, $subItem->description, self::status($subItem)];
                }
            },
        ];
    }

    /** @return array{modules: list<string>, filename: string, headings: list<string>, columns: list<list<string>>, query: Builder, rows: Closure(Model): iterable<list<mixed>>} */
    private static function godowns(): array
    {
        return [
            'modules' => ['godowns'],
            'filename' => 'godowns',
            'headings' => ['Godown Code', 'Godown Name', 'Country', 'City', 'Address', 'Companies', 'Status'],
            'columns' => [[], ['godowns.name'], ['godowns.city_id'], ['godowns.city_id'], ['godowns.address'], [], [], ['godowns.status']],
            'query' => Godown::query()->with(['city.country:id,name', 'companies:id,name'])->orderBy('name')->orderBy('id'),
            'rows' => fn (Godown $godown): array => [[
                $godown->code, $godown->name, $godown->city?->country?->name, $godown->city?->name, $godown->address,
                $godown->companies->pluck('name')->implode(', '), self::status($godown),
            ]],
        ];
    }

    /** @return array{modules: list<string>, filename: string, headings: list<string>, columns: list<list<string>>, query: Builder, rows: Closure(Model): iterable<list<mixed>>} */
    private static function ports(): array
    {
        return [
            'modules' => ['ports'],
            'filename' => 'ports',
            'headings' => ['Port Code', 'Port Name', 'From Country', 'To Country', 'Port City', 'Closest Godown', 'Goods Come By', 'Status'],
            'columns' => [[], ['ports.name'], ['ports.country_id'], ['ports.other_country_id'], ['ports.city_id'], ['ports.godown_id'], ['ports.transport_modes'], ['ports.status']],
            'query' => Port::query()->with(['country:id,name', 'otherCountry:id,name', 'city:id,name', 'godown:id,name'])->orderBy('name')->orderBy('id'),
            'rows' => fn (Port $port): array => [[
                $port->code, $port->name, $port->country?->name, $port->otherCountry?->name, $port->city?->name, $port->godown?->name,
                implode(', ', $port->transport_modes ?? []), self::status($port),
            ]],
        ];
    }

    /** @return array{modules: list<string>, filename: string, headings: list<string>, columns: list<list<string>>, query: Builder, rows: Closure(Model): iterable<list<mixed>>} */
    private static function cashAccounts(): array
    {
        return [
            'modules' => ['cash-accounts'],
            'filename' => 'cash-accounts',
            'headings' => ['Code', 'Cash Account', 'Company', 'City', 'Currency', 'Opening Balance', 'Notes', 'Status'],
            'columns' => self::prefixed('cash-accounts', [[], ['name'], ['company_id'], ['city_id'], ['currency'], ['opening_balance'], ['notes'], ['status']]),
            'query' => CashAccount::query()->with(['company:id,name', 'city:id,name'])->orderBy('display_sequence')->orderBy('id'),
            'rows' => fn (CashAccount $account): array => [[
                $account->code, $account->name, $account->company?->name, $account->city?->name, $account->currency, $account->opening_balance, $account->notes, self::status($account),
            ]],
        ];
    }

    /** @return array{modules: list<string>, filename: string, headings: list<string>, columns: list<list<string>>, query: Builder, rows: Closure(Model): iterable<list<mixed>>} */
    private static function cashEntries(): array
    {
        return [
            'modules' => ['cash-entries'],
            'filename' => 'cash-entries',
            'headings' => ['Entry', 'Date', 'Type', 'Cash Account', 'Currency', 'Amount', 'Person', 'Expense Category', 'Bank Account', 'To Cash Account', 'Amount Received', 'Notes', 'Entered By'],
            'columns' => self::prefixed('cash-entries', [[], ['entry_date'], ['type'], ['cash_account_id'], ['cash_account_id'], ['amount'], ['person_id'], ['expense_category_id'], ['person_bank_account_id'], ['to_cash_account_id'], ['to_amount'], ['notes'], []]),
            'query' => CashEntry::query()->with(CashEntry::DETAIL_RELATIONS)->orderBy('entry_date')->orderBy('id'),
            'rows' => fn (CashEntry $entry): array => [[
                $entry->code, $entry->entry_date, $entry->type, $entry->cashAccount?->name, $entry->cashAccount?->currency, $entry->amount, $entry->person?->displayName(),
                $entry->expenseCategory?->name, Vouchers::accountLabel($entry->bankAccount), $entry->toCashAccount?->name, $entry->to_amount, $entry->notes, $entry->creator?->name,
            ]],
        ];
    }

    /** @return array{modules: list<string>, filename: string, headings: list<string>, columns: list<list<string>>, query: Builder, rows: Closure(Model): iterable<list<mixed>>} */
    private static function tradeParties(): array
    {
        return [
            'modules' => ['trade-parties'],
            'filename' => 'trade-parties',
            'headings' => ['Party Code', 'Company Name', 'Party Type', 'Address', 'Country', 'City', 'Postal Code', 'Telephone', 'Fax', 'Email', 'NTN', 'STRN', 'Owner', 'Owner CNIC', 'Owner Passport', 'Status'],
            'columns' => self::prefixed('trade-parties', [[], ['company_id'], ['party_types'], ['company_id'], ['company_id'], ['company_id'], ['company_id'], ['company_id'], ['company_id'], ['company_id'], ['company_id'], ['company_id'], ['company_id'], ['company_id'], ['company_id'], ['status']]),
            'query' => TradeParty::query()->with(TradeParty::DETAIL_RELATIONS)->orderBy(Company::select('name')->whereColumn('companies.id', 'trade_parties.company_id'))->orderBy('id'),
            'rows' => function (TradeParty $party): array {
                $company = $party->company ? RecordService::tradePartyCompany($party->company) : [];
                $owner = $company['owners'][0] ?? [];

                return [[
                    $party->code, $company['name'] ?? null, implode(', ', $party->party_types ?? []), $company['address'] ?? null, $company['country_name'] ?? null, $company['city_name'] ?? null, $company['postal_code'] ?? null,
                    $company['contact_number'] ?? null, $company['fax_number'] ?? null, $company['email'] ?? null, $company['ntn'] ?? null, $company['strn'] ?? null,
                    $owner['name'] ?? null, self::cnic($owner['cnic'] ?? null), $owner['passport_number'] ?? null, self::status($party),
                ]];
            },
        ];
    }

    /** @return array{modules: list<string>, filename: string, headings: list<string>, columns: list<list<string>>, query: Builder, rows: Closure(Model): iterable<list<mixed>>} */
    private static function people(): array
    {
        return [
            'modules' => ['people'],
            'filename' => 'people',
            'headings' => ['Code', 'Full Name', 'Father / Husband Name', 'Mother Name', 'CNIC', 'Passport Number', 'Date of Birth', 'Gender', 'NTN', 'STRN', 'Place', 'Employee', 'Status'],
            'columns' => self::prefixed('people', [[], ['name'], ['father_husband_name'], ['mother_name'], ['cnic'], ['passport_number'], ['date_of_birth'], ['gender'], ['ntn'], ['strn'], ['city_id', 'place'], ['is_employee'], ['status']]),
            'query' => Person::query()->with('city:id,name')->orderBy('name')->orderBy('id'),
            'rows' => fn (Person $person): array => [[
                $person->code, $person->name, $person->father_husband_name, $person->mother_name, self::cnic($person->cnic), $person->passport_number, $person->date_of_birth, $person->gender, $person->ntn, $person->strn,
                $person->city?->name ?? $person->place, (bool) $person->is_employee, self::status($person),
            ]],
        ];
    }
}
