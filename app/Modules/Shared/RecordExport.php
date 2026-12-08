<?php

namespace App\Modules\Shared;

use App\Models\Bank;
use App\Models\BankBranch;
use App\Models\City;
use App\Models\Company;
use App\Models\Country;
use App\Models\Godown;
use App\Models\Item;
use App\Models\Person;
use App\Models\PersonBankAccount;
use App\Models\SubItem;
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
    public const ENTITIES = ['companies', 'countries', 'banks', 'bank-accounts', 'employee-types', 'business-types', 'markas', 'people', 'items', 'godowns'];

    /**
     * @return array{modules: list<string>, filename: string, headings: list<string>, query: Builder, rows: Closure(Model): iterable<list<mixed>>}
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
            default => abort(404, 'This list cannot be exported.'),
        };
    }

    /** One CSV cell: dates as Y-m-d, booleans as Yes / No, and text that a spreadsheet would run as a formula made inert (phone numbers and amounts are left as they are). */
    public static function cell(mixed $value): string
    {
        if ($value === null) {
            return '';
        }
        if (is_bool($value)) {
            return $value ? 'Yes' : 'No';
        }
        if ($value instanceof DateTimeInterface) {
            return $value->format('Y-m-d');
        }
        $text = (string) $value;
        $isPhoneOrNumber = preg_match('/^[+-]?[\d\s().\/-]+$/', $text) === 1;
        if ($text !== '' && in_array($text[0], ['=', '+', '-', '@', "\t", "\r"], true) && ! $isPhoneOrNumber) {
            return "'".$text;
        }

        return $text;
    }

    private static function status(Model $record, string $key = 'status'): string
    {
        return $record->getAttribute($key) ? 'Active' : 'Inactive';
    }

    /** @return array{modules: list<string>, filename: string, headings: list<string>, query: Builder, rows: Closure(Model): iterable<list<mixed>>} */
    private static function companies(): array
    {
        $primary = fn ($query) => $query->where('status', true)->orderByDesc('is_primary')->orderBy('id');

        return [
            'modules' => ['companies'],
            'filename' => 'companies',
            'headings' => ['Code', 'Company Name', 'Short Name', 'Type', 'Parent Company', 'NTN', 'STRN', 'WeBOC ID', 'PSW ID', 'Primary Contact', 'Primary Email', 'Primary Address', 'Website', 'Default Company', 'Status'],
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

    /** @return array{modules: list<string>, filename: string, headings: list<string>, query: Builder, rows: Closure(Model): iterable<list<mixed>>} */
    private static function countries(): array
    {
        return [
            'modules' => ['geography'],
            'filename' => 'countries-and-cities',
            'headings' => ['Country Code', 'Country', 'Short Name', 'Currency', 'Dial Code', 'Display Order', 'Country Status', 'City Code', 'City', 'City Short Name 1', 'City Short Name 2', 'City Status'],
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

    /** @return array{modules: list<string>, filename: string, headings: list<string>, query: Builder, rows: Closure(Model): iterable<list<mixed>>} */
    private static function banks(): array
    {
        return [
            'modules' => ['banks'],
            'filename' => 'banks-and-branches',
            'headings' => ['Bank Code', 'Bank Name', 'Short Name', 'Bank Number', 'SWIFT Code', 'Country', 'UAN', 'Helpline', 'Contact Number', 'Main Website', 'Bank Status', 'Branch Code', 'Branch Name', 'City', 'Branch Number', 'NIFT Code', 'Branch Email', 'Branch Portal URL', 'Branch Address', 'Branch Status'],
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

    /** @return array{modules: list<string>, filename: string, headings: list<string>, query: Builder, rows: Closure(Model): iterable<list<mixed>>} */
    private static function bankAccounts(): array
    {
        $categories = ['is_our_account' => 'Our Account', 'is_cheque' => 'Cheque', 'is_beneficiary' => 'Beneficiary', 'is_employee' => 'Employee', 'is_company' => 'Company', 'is_other' => 'Other'];

        return [
            'modules' => ['person-accounts'],
            'filename' => 'bank-accounts',
            'headings' => ['Account Title', 'Short Title', 'Account Number', 'IBAN', 'Account Type', 'Bank', 'Branch', 'City', 'Country', 'Categories', 'Linked Person', 'Legal Account Company', 'Account Holder Name', 'Account Holder CNIC / NIC', 'Authorized Signatory', 'Authorized Signatory CNIC', 'Account Address', 'Account Mobile Number', 'Opening Balance Date', 'Opening Balance', 'Status'],
            'query' => PersonBankAccount::query()->with(['branch.bank:id,name', 'branch.city.country:id,name', 'person:id,name', 'company:id,name'])->orderBy('account_title')->orderBy('id'),
            'rows' => fn (PersonBankAccount $account): array => [[
                $account->account_title, $account->short_title, $account->account_number, $account->iban, $account->account_type,
                $account->branch?->bank?->name, $account->branch?->name, $account->branch?->city?->name, $account->branch?->city?->country?->name,
                implode(', ', array_values(array_filter($categories, fn (string $label, string $flag): bool => (bool) $account->getAttribute($flag), ARRAY_FILTER_USE_BOTH))),
                $account->person?->name, $account->company?->name, $account->account_holder_name, $account->account_holder_cnic, $account->authorized_signatory_name, $account->authorized_signatory_cnic, $account->address, $account->mobile_number,
                $account->opening_balance_date, $account->opening_balance, self::status($account),
            ]],
        ];
    }

    /** @return array{modules: list<string>, filename: string, headings: list<string>, query: Builder, rows: Closure(Model): iterable<list<mixed>>} */
    private static function named(string $entity, string $filename, string $label): array
    {
        return [
            'modules' => [EntityRegistry::get($entity)['module']],
            'filename' => $filename,
            'headings' => ['Code', $label, 'Status'],
            'query' => EntityRegistry::get($entity)['model']::query()->orderBy('name')->orderBy('id'),
            'rows' => fn (Model $record): array => [[$record->getAttribute('code'), $record->getAttribute('name'), self::status($record)]],
        ];
    }

    /** @return array{modules: list<string>, filename: string, headings: list<string>, query: Builder, rows: Closure(Model): iterable<list<mixed>>} */
    private static function markas(): array
    {
        return [
            'modules' => ['markas'],
            'filename' => 'markas',
            'headings' => ['Marka Code', 'Marka Description', 'Status'],
            'query' => EntityRegistry::get('markas')['model']::query()->orderBy('code')->orderBy('id'),
            'rows' => fn (Model $marka): array => [[$marka->getAttribute('code'), $marka->getAttribute('description'), self::status($marka)]],
        ];
    }

    /** @return array{modules: list<string>, filename: string, headings: list<string>, query: Builder, rows: Closure(Model): iterable<list<mixed>>} */
    private static function items(): array
    {
        return [
            'modules' => ['items'],
            'filename' => 'items',
            'headings' => ['Item Code', 'Item Name', 'Item Description', 'Status', 'Sub-item Code', 'Sub-item Name', 'Sub-item Description', 'Sub-item Status'],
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

    /** @return array{modules: list<string>, filename: string, headings: list<string>, query: Builder, rows: Closure(Model): iterable<list<mixed>>} */
    private static function godowns(): array
    {
        return [
            'modules' => ['godowns'],
            'filename' => 'godowns',
            'headings' => ['Godown Code', 'Godown Name', 'Country', 'City', 'Address', 'Companies', 'Sub-companies', 'Status'],
            'query' => Godown::query()->with(['city.country:id,name', 'companies:id,name', 'subCompanies:id,name'])->orderBy('name')->orderBy('id'),
            'rows' => fn (Godown $godown): array => [[
                $godown->code, $godown->name, $godown->city?->country?->name, $godown->city?->name, $godown->address,
                $godown->companies->pluck('name')->implode(', '), $godown->subCompanies->pluck('name')->implode(', '), self::status($godown),
            ]],
        ];
    }

    /** @return array{modules: list<string>, filename: string, headings: list<string>, query: Builder, rows: Closure(Model): iterable<list<mixed>>} */
    private static function people(): array
    {
        return [
            'modules' => ['people'],
            'filename' => 'people',
            'headings' => ['Code', 'Full Name', 'Father / Husband Name', 'CNIC', 'Date of Birth', 'Gender', 'NTN', 'STRN', 'Place', 'Employee', 'Status'],
            'query' => Person::query()->with('city:id,name')->orderBy('name')->orderBy('id'),
            'rows' => fn (Person $person): array => [[
                $person->code, $person->name, $person->father_husband_name, $person->cnic, $person->date_of_birth, $person->gender, $person->ntn, $person->strn,
                $person->city?->name ?? $person->place, (bool) $person->is_employee, self::status($person),
            ]],
        ];
    }
}
