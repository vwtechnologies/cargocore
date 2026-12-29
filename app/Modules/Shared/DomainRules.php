<?php

namespace App\Modules\Shared;

use App\Models\Bank;
use App\Models\BankBranch;
use App\Models\BankOfficer;
use App\Models\CashAccount;
use App\Models\CashEntry;
use App\Models\Cheque;
use App\Models\City;
use App\Models\Company;
use App\Models\CompanyAddress;
use App\Models\CompanyOwner;
use App\Models\Person;
use App\Models\PersonBankAccount;
use App\Models\PersonClassification;
use App\Models\PersonCompany;
use App\Models\PersonMarka;
use App\Models\Record;
use App\Models\SubItem;
use App\Models\TradeParty;
use App\Models\User;
use App\Modules\Access\Access;
use App\Modules\Cash\CashRules;
use App\Modules\Cheques\ChequeRules;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class DomainRules
{
    public static function fail(string $key, string $message): never
    {
        throw ValidationException::withMessages([$key => $message]);
    }

    public static function check(string $entity, array &$data, ?Record $record, User $user): void
    {
        if ($entity === 'godowns' && (int) City::findOrFail($data['city_id'])->country_id !== (int) $data['country_id']) {
            self::fail('city_id', 'Select a city in the selected country.');
        }
        if ($entity === 'ports') {
            if ((int) $data['other_country_id'] === (int) $data['country_id']) {
                self::fail('other_country_id', 'The To country must be different from the From country.');
            }
            if ((int) City::findOrFail($data['city_id'])->country_id !== (int) $data['other_country_id']) {
                self::fail('city_id', 'Select a city in the To country.');
            }
        }
        if ($entity === 'trade-parties' && ! empty($data['company_id'])) {
            if ((int) $data['company_id'] !== (int) $record?->getAttribute('company_id') && ! Company::whereKey($data['company_id'])->where('status', true)->exists()) {
                self::fail('company_id', 'Select an active company.');
            }
            if (TradeParty::where('company_id', $data['company_id'])->whereKeyNot($record?->getKey() ?? 0)->exists()) {
                self::fail('company_id', 'This company is already a trade party.');
            }
        }
        if ($entity === 'companies') {
            $parent = array_key_exists('parent_company_id', $data) ? $data['parent_company_id'] : $record?->getAttribute('parent_company_id');
            $link = array_key_exists('parent_link', $data) ? $data['parent_link'] : $record?->getAttribute('parent_link');
            if (empty($parent)) {
                $data['parent_link'] = null;
            } elseif (empty($link)) {
                $data['parent_link'] = Company::GROUP;
            } elseif (! in_array($link, Company::PARENT_LINKS, true)) {
                self::fail('parent_link', 'Choose whether this is a group company or a linked company.');
            } else {
                $data['parent_link'] = $link;
            }
        }
        if ($entity === 'companies' && ! empty($data['parent_company_id'])) {
            $ancestor = (int) $data['parent_company_id'];
            $visited = $record ? [$record->id] : [];
            while ($ancestor) {
                if (in_array($ancestor, $visited, true)) {
                    self::fail('parent_company_id', 'A company cannot be its own parent or a descendant of itself.');
                }
                $visited[] = $ancestor;
                $ancestor = (int) DB::table('companies')->where('id', $ancestor)->value('parent_company_id');
            }
        }
        if (in_array($entity, ['company-contacts', 'company-emails', 'company-addresses', 'branch-contacts'], true)) {
            $active = (bool) ($data['status'] ?? $record?->status ?? true);
            if (! $active) {
                if ($data['is_primary'] ?? false) {
                    self::fail('is_primary', 'A primary record must be active.');
                }
                $data['is_primary'] = false;
            }
            if ($data['is_primary'] ?? false) {
                $definition = EntityRegistry::get($entity);
                $model = $definition['model'];
                $parentKey = $definition['parent']['key'];
                foreach ($model::where($parentKey, $data[$parentKey])->where('is_primary', true)->where('id', '!=', $record?->id ?? 0)->lockForUpdate()->get() as $old) {
                    $before = $old->toArray();
                    $old->is_primary = false;
                    $old->version++;
                    $old->save();
                    Audit::record('update', $entity, $old->id, $before, $old->toArray(), $old->company_id);
                }
            }
        }
        if ($entity === 'company-addresses') {
            $country = array_key_exists('country_id', $data) ? $data['country_id'] : $record?->country_id;
            if (! $country && (! $record || $record->country_id)) {
                self::fail('country_id', 'Select a country for this address.');
            }
            $city = array_key_exists('city_id', $data) ? $data['city_id'] : $record?->city_id;
            if ($city && (! $country || (int) City::findOrFail($city)->country_id !== (int) $country)) {
                self::fail('city_id', 'Select a city in the address country.');
            }
        }
        if ($entity === 'company-owners') {
            $personId = array_key_exists('person_id', $data) ? $data['person_id'] : $record?->person_id;
            if ($personId) {
                $person = Person::findOrFail($personId);
                $data['name'] = $person->name;
                $data['cnic'] = $person->cnic;
                if (CompanyOwner::where('company_id', $data['company_id'])->where('person_id', $person->id)->where('id', '!=', $record?->id ?? 0)->exists()) {
                    self::fail('person_id', 'This person is already linked to the company.');
                }
            } elseif (empty($data['name'] ?? $record?->name)) {
                self::fail('name', 'Select a Person or enter a name.');
            }
            $percentage = array_key_exists('ownership_percentage', $data) ? $data['ownership_percentage'] : $record?->ownership_percentage;
            if ($percentage !== null && ((float) $percentage < 0 || (float) $percentage > 100)) {
                self::fail('ownership_percentage', 'Ownership must be between 0 and 100.');
            }
            $total = CompanyOwner::where('company_id', $data['company_id'])->where('status', true)->where('id', '!=', $record?->id ?? 0)->sum('ownership_percentage');
            if (($data['status'] ?? $record?->status ?? true) && (int) round((float) $total * 100) + (int) round((float) $percentage * 100) > 10000) {
                self::fail('ownership_percentage', 'Total active ownership cannot exceed 100%.');
            }
        }
        if ($entity === 'employee-types') {
            if (empty($data['type_number']) && ! $record?->type_number) {
                $data['type_number'] = ((int) DB::table('employee_types')->max('type_number')) + 1;
            }
        }
        if ($entity === 'companies') {
            if (($data['is_default'] ?? false) && ! ($data['status'] ?? true)) {
                self::fail('is_default', 'A default record must be active.');
            }
            if ($record?->is_default && (! ($data['status'] ?? $record->status) || (array_key_exists('is_default', $data) && ! $data['is_default']))) {
                self::fail('is_default', 'Select another active default before changing this record.');
            }
            if (! Company::exists()) {
                $data['is_default'] = true;
                if (! ($data['status'] ?? true)) {
                    self::fail('status', 'The first company must be active.');
                }
            }
            if ($data['is_default'] ?? false) {
                foreach (Company::query()->where('is_default', true)->where('id', '!=', $record?->id ?? 0)->lockForUpdate()->get() as $old) {
                    Access::company($user, $old->id);
                    $before = $old->toArray();
                    $old->is_default = false;
                    $old->version++;
                    $old->save();
                    Audit::record('update', $entity, $old->id, $before, $old->toArray(), $old->id, $old->name);
                }
            }
        }
        if ($entity === 'cities' || $entity === 'branches') {
            self::assertNoDuplicateCodes($entity, array_merge($record?->only(['country_id', 'bank_id', 'name', 'short_name_1', 'short_name_2', 'branch_code']) ?? [], $data), $record?->id);
        }
        if ($entity === 'branches') {
            $bank = Bank::find($data['bank_id'] ?? null);
            if ($bank?->country_id && (int) City::findOrFail($data['city_id'])->country_id !== (int) $bank->country_id) {
                self::fail('city_id', 'Select a city in the bank country.');
            }
            $countryId = $data['country_id'] ?? $bank?->country_id;
            if ($countryId && (int) City::findOrFail($data['city_id'])->country_id !== (int) $countryId) {
                self::fail('city_id', 'Select a city in the selected country.');
            }
        }
        if ($entity === 'accounts' || $entity === 'bank-accounts') {
            $value = fn (string $key): mixed => array_key_exists($key, $data) ? $data[$key] : $record?->getAttribute($key);
            if ($value('is_our_account') && ! $value('company_id')) {
                self::fail('company_id', 'Select which of our companies holds this account.');
            }
            if ($value('is_employee') && ! $value('person_id')) {
                self::fail('person_id', 'Link the employee this account belongs to.');
            }
            foreach (['sms_alert' => PersonBankAccount::SMS_ALERTS, 'internet_banking_status' => PersonBankAccount::BANKING_STATUSES, 'held_as' => PersonBankAccount::HOLDING_TYPES, 'authorized_signatory_type' => PersonBankAccount::SIGNATORY_TYPES, 'second_signatory_type' => PersonBankAccount::SIGNATORY_TYPES, 'third_signatory_type' => PersonBankAccount::SIGNATORY_TYPES, 'signing_rule' => PersonBankAccount::SIGNING_RULES] as $key => $options) {
                if (! empty($data[$key]) && ! in_array($data[$key], $options, true)) {
                    self::fail($key, 'Select one of: '.implode(', ', $options).'.');
                }
            }
            $signatories = array_filter(PersonBankAccount::SIGNATORY_NAMES, fn (string $key): bool => filled($value($key)));
            if (count($signatories) < 2 && filled($value('signing_rule'))) {
                $data['signing_rule'] = null;
            }
            foreach ([1, 2] as $smsSlot) {
                if (blank($value("sms_number_{$smsSlot}")) && (array_key_exists("sms_number_{$smsSlot}", $data) || array_key_exists("sms_number_{$smsSlot}_with_balance", $data))) {
                    $data["sms_number_{$smsSlot}_with_balance"] = false;
                }
            }
            $bankingLinks = array_values(array_filter(array_map(fn (string $key): string => strtolower(rtrim(trim((string) $value($key)), '/')), PersonBankAccount::BANKING_LINKS)));
            if (count($bankingLinks) !== count(array_unique($bankingLinks))) {
                self::fail('internet_banking_link_2', 'Each internet banking link must be different.');
            }
            $linkedPersonId = $value('person_id');
            $otherPeople = array_filter(['second_person_id' => (int) $value('second_person_id'), 'third_person_id' => (int) $value('third_person_id')]);
            if ($otherPeople !== []) {
                if (! $linkedPersonId) {
                    self::fail('person_id', 'Link the main person first.');
                }
                if (! in_array($value('held_as'), [PersonBankAccount::HELD_JOINT, PersonBankAccount::HELD_FIRM], true)) {
                    self::fail('held_as', 'Choose whether this is a joint account or a company / firm account.');
                }
                $seen = [(int) $linkedPersonId];
                foreach ($otherPeople as $key => $otherPersonId) {
                    if (in_array($otherPersonId, $seen, true)) {
                        self::fail($key, 'This person is already linked to this account.');
                    }
                    $seen[] = $otherPersonId;
                }
            }
            if ($linkedPersonId && $value('held_as') !== PersonBankAccount::HELD_FIRM) {
                $person = Person::findOrFail($linkedPersonId);
                foreach (['father_name' => 'father_husband_name', 'mother_name' => 'mother_name'] as $key => $personKey) {
                    if (((int) $linkedPersonId !== (int) $record?->person_id || blank($value($key))) && filled($person->getAttribute($personKey))) {
                        $data[$key] = ($data[$key] ?? null) ?: $person->getAttribute($personKey);
                    }
                }
            }
            $addressId = array_key_exists('company_address_id', $data) ? $data['company_address_id'] : $record?->company_address_id;
            $companyId = array_key_exists('company_id', $data) ? $data['company_id'] : $record?->company_id;
            if ($addressId) {
                $address = CompanyAddress::findOrFail($addressId);
                if (! $companyId || (int) $address->company_id !== (int) $companyId) {
                    self::fail('company_address_id', 'Select an address belonging to the legal account company.');
                }
            }
            $branch = BankBranch::with('city')->findOrFail($data['bank_branch_id']);
            if ((int) $branch->bank_id !== (int) $data['bank_id'] || (int) $branch->city_id !== (int) $data['city_id'] || (int) $branch->city->country_id !== (int) $data['country_id']) {
                self::fail('bank_branch_id', 'Bank, country, city and branch must match.');
            }
            if (empty($data['account_number']) && empty($data['iban'])) {
                self::fail('account_number', 'Enter an account number or IBAN.');
            }
            if (! empty($data['iban'])) {
                $iban = strtoupper(preg_replace('/\s+/', '', $data['iban']));
                if (! preg_match('/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/', $iban)) {
                    self::fail('iban', 'Enter a valid IBAN.');
                }
                $rearranged = substr($iban, 4).substr($iban, 0, 4);
                $digits = '';
                foreach (str_split($rearranged) as $char) {
                    $digits .= ctype_alpha($char) ? (string) (ord($char) - 55) : $char;
                }
                $remainder = 0;
                foreach (str_split($digits) as $digit) {
                    $remainder = ($remainder * 10 + (int) $digit) % 97;
                }
                if ($remainder !== 1) {
                    self::fail('iban', 'The IBAN checksum is invalid.');
                } $data['iban'] = $iban;
            }
            $duplicate = PersonBankAccount::query()->whereKeyNot($record?->id ?? 0)->where(function ($query) use ($data) {
                if (! empty($data['iban'])) {
                    $query->orWhere('iban', $data['iban']);
                }
                if (! empty($data['account_number'])) {
                    $query->orWhere(fn ($same) => $same->where('bank_branch_id', $data['bank_branch_id'])->where('account_number', $data['account_number']));
                }
            })->first();
            if ($duplicate) {
                self::fail(! empty($data['iban']) && $duplicate->iban === $data['iban'] ? 'iban' : 'account_number', 'This bank account already exists ('.$duplicate->account_title.'). Open it in Bank Accounts and add the category there instead of creating a duplicate.');
            }
        }
        if ($entity === 'sub-items' && SubItem::where('item_id', $data['item_id'])->where('name', trim((string) $data['name']))->where('id', '!=', $record?->id ?? 0)->exists()) {
            self::fail('name', 'This item already has a sub-item with this name.');
        }
        if ($entity === 'officers') {
            if (! empty($data['bank_branch_id']) && (int) BankBranch::findOrFail($data['bank_branch_id'])->bank_id !== (int) $data['bank_id']) {
                self::fail('bank_branch_id', 'This branch belongs to another bank.');
            }
            if (BankOfficer::withTrashed()->where('bank_id', $data['bank_id'])->where('person_id', $data['person_id'])->where('bank_branch_id', $data['bank_branch_id'] ?? null)->where('id', '!=', $record?->id ?? 0)->exists()) {
                self::fail('person_id', 'This officer is already assigned here.');
            }
        }
        if ($entity === 'contacts' && ! array_filter(array_intersect_key($data, array_flip(['address', 'phone', 'mobile', 'other_number', 'email'])))) {
            self::fail('address', 'Enter at least one address, phone, mobile, other number or email.');
        }
        if ($entity === 'person-markas' && PersonMarka::where('person_id', $data['person_id'])->where('marka_id', $data['marka_id'])->where('id', '!=', $record?->id ?? 0)->exists()) {
            self::fail('marka_id', 'This Marka is already linked to this person.');
        }
        if ($entity === 'associations') {
            Access::company($user, (int) $data['company_id']);
            if (PersonCompany::withTrashed()->where('person_id', $data['person_id'])->where('company_id', $data['company_id'])->where('id', '!=', $record?->id ?? 0)->exists()) {
                self::fail('company_id', 'This person already has an association with this company.');
            }
            if ($record && (int) $record->company_id !== (int) $data['company_id']) {
                self::fail('company_id', 'Create another association to use a different company.');
            }
        }
        if ($entity === 'cheques') {
            ChequeRules::check($data, $record instanceof Cheque ? $record : null);
        }
        if ($entity === 'cash-accounts') {
            CashRules::checkAccount($data, $record instanceof CashAccount ? $record : null);
        }
        if ($entity === 'cash-entries') {
            CashRules::checkEntry($data, $record instanceof CashEntry ? $record : null, $user);
        }
        if ($entity === 'classifications') {
            $association = PersonCompany::findOrFail($data['person_company_id']);
            Access::company($user, $association->company_id);
            if (PersonClassification::withTrashed()->where('person_company_id', $data['person_company_id'])->where('business_type_id', $data['business_type_id'])->where('id', '!=', $record?->id ?? 0)->exists()) {
                self::fail('business_type_id', 'This business role already exists for this association.');
            }
        }
    }

    /**
     * Blocks a city name or short name already used by another city of the same country, and a
     * branch code already used by another branch of the same bank. Capitals and outer spaces are ignored.
     *
     * @param  'cities'|'branches'  $entity
     * @param  array<string, mixed>  $values  the record's values after the change
     */
    public static function assertNoDuplicateCodes(string $entity, array $values, ?int $ignoreId): void
    {
        $normalize = fn (mixed $value): string => mb_strtolower(trim((string) $value));
        if ($entity === 'branches') {
            $code = $normalize($values['branch_code'] ?? '');
            if ($code === '' || empty($values['bank_id'])) {
                return;
            }
            $other = BankBranch::query()->where('bank_id', $values['bank_id'])->whereKeyNot($ignoreId ?? 0)
                ->whereRaw('LOWER(TRIM(branch_code)) = ?', [$code])->first();
            if ($other) {
                self::fail('branch_code', 'Branch code '.trim((string) $values['branch_code']).' is already used by '.$other->name.' of this bank.');
            }

            return;
        }
        if (empty($values['country_id'])) {
            return;
        }
        $others = fn () => City::query()->where('country_id', $values['country_id'])->whereKeyNot($ignoreId ?? 0);
        $name = $normalize($values['name'] ?? '');
        if ($name !== '' && $others()->whereRaw('LOWER(TRIM(name)) = ?', [$name])->exists()) {
            self::fail('name', 'A city named '.trim((string) $values['name']).' already exists in this country.');
        }
        $shortNames = [];
        foreach (['short_name_1', 'short_name_2'] as $key) {
            $short = $normalize($values[$key] ?? '');
            if ($short === '') {
                continue;
            }
            if (in_array($short, $shortNames, true)) {
                self::fail($key, 'Short name 2 must be different from short name 1.');
            }
            $shortNames[] = $short;
            $other = $others()->where(fn ($query) => $query->whereRaw('LOWER(TRIM(short_name_1)) = ?', [$short])->orWhereRaw('LOWER(TRIM(short_name_2)) = ?', [$short]))->first();
            if ($other) {
                self::fail($key, 'Short name '.trim((string) $values[$key]).' is already used by '.$other->name.' in this country.');
            }
        }
    }

    public static function assertDeletable(string $entity, Record $record): void
    {
        if ($record->getAttribute('is_default')) {
            self::fail('record', 'Select a replacement default before deleting this record.');
        }
        $references = [
            'companies' => [['companies', 'parent_company_id'], ['company_contacts', 'company_id'], ['company_emails', 'company_id'], ['company_addresses', 'company_id'], ['company_owners', 'company_id'], ['person_bank_accounts', 'company_id'], ['person_companies', 'company_id'], ['company_user', 'company_id'], ['company_godown', 'company_id'], ['stock_movements', 'company_id'], ['ledger_entries', 'company_id'], ['trade_parties', 'company_id'], ['cash_accounts', 'company_id']],
            'godowns' => [['stock_movements', 'godown_id'], ['ports', 'godown_id']], 'sub-items' => [['stock_movements', 'sub_item_id']],
            'accounts' => [['ledger_entries', 'person_bank_account_id'], ['ledger_entries', 'party_bank_account_id'], ['bank_statements', 'person_bank_account_id'], ['cheques', 'person_bank_account_id'], ['cheques', 'deposit_account_id'], ['cash_entries', 'person_bank_account_id']],
            'bank-accounts' => [['ledger_entries', 'person_bank_account_id'], ['ledger_entries', 'party_bank_account_id'], ['bank_statements', 'person_bank_account_id'], ['cheques', 'person_bank_account_id'], ['cheques', 'deposit_account_id'], ['cash_entries', 'person_bank_account_id']],
            'company-addresses' => [['person_bank_accounts', 'company_address_id']],
            'countries' => [['cities', 'country_id'], ['company_addresses', 'country_id'], ['cheques', 'country_id'], ['ports', 'country_id'], ['ports', 'other_country_id']], 'cities' => [['company_addresses', 'city_id'], ['bank_branches', 'city_id'], ['people', 'city_id'], ['godowns', 'city_id'], ['ports', 'city_id'], ['cash_accounts', 'city_id']],
            'banks' => [['bank_branches', 'bank_id'], ['bank_officers', 'bank_id'], ['cheques', 'bank_id']],
            'branches' => [['cheques', 'bank_branch_id'], ['bank_officers', 'bank_branch_id'], ['person_bank_accounts', 'bank_branch_id'], ['bank_branch_contacts', 'bank_branch_id']],
            'people' => [['company_owners', 'person_id'], ['person_contacts', 'person_id'], ['person_bank_accounts', 'person_id'], ['person_bank_accounts', 'second_person_id'], ['person_bank_accounts', 'third_person_id'], ['person_companies', 'person_id'], ['person_markas', 'person_id'], ['employee_profiles', 'person_id'], ['bank_officers', 'person_id'], ['documents', 'person_id'], ['users', 'person_id'], ['cheques', 'party_person_id'], ['cash_entries', 'person_id']],
            'markas' => [['person_markas', 'marka_id']],
            'items' => [['sub_items', 'item_id'], ['stock_movements', 'item_id']],
            'associations' => [['person_classifications', 'person_company_id']],
            'employee-types' => [['employee_profile_type', 'employee_type_id']], 'business-types' => [['person_classifications', 'business_type_id']],
            'cash-accounts' => [['cash_entries', 'cash_account_id'], ['cash_entries', 'to_cash_account_id'], ['ledger_entries', 'cash_account_id']],
            'expense-categories' => [['cash_entries', 'expense_category_id']],
        ];
        if ($record instanceof CashEntry) {
            CashRules::assertDateOpen($record, 'deleted');
        }
        if ($entity === 'cheques' && $record->getAttribute('ledger_voucher_id') !== null) {
            self::fail('record', 'This cheque is cleared and posted to the khata. Undo the clearing before deleting it.');
        }
        if ($entity === 'business-types' && $record->is_employee) {
            self::fail('record', 'The Employee business role is a system reference. Deactivate it instead.');
        }
        foreach ($references[$entity] ?? [] as [$table,$key]) {
            if (DB::table($table)->where($key, $record->id)->exists()) {
                self::fail('record', 'This record is referenced. Deactivate it to preserve its history.');
            }
        }
    }
}
