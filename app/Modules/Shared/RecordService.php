<?php

namespace App\Modules\Shared;

use App\Models\Bank;
use App\Models\CashEntry;
use App\Models\Company;
use App\Models\CompanyContact;
use App\Models\CompanyEmail;
use App\Models\CompanyOwner;
use App\Models\EmployeeProfile;
use App\Models\Godown;
use App\Models\Person;
use App\Models\PersonBankAccount;
use App\Models\PersonClassification;
use App\Models\PersonCompany;
use App\Models\PersonContact;
use App\Models\Record;
use App\Models\TradeParty;
use App\Modules\Access\Access;
use App\Modules\Access\FieldAccess;
use App\Modules\Cash\CashRules;
use App\Modules\Cheques\ChequeAlerts;
use App\Modules\Ledgers\Vouchers;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;

class RecordService
{
    public function parent(Request $request, string $entity, ?string $parentEntity, ?int $parentId): array
    {
        $definition = EntityRegistry::get($entity);
        $parent = $definition['parent'];
        if (! $parent) {
            abort_if($parentEntity !== null, 404);

            return [];
        }
        if ($parentEntity === null) {
            return [];
        }
        abort_unless($parent['entity'] === $parentEntity, 404);
        $parentDef = EntityRegistry::get($parentEntity);
        Access::authorize($request->user(), $parentDef['module'], 'view');
        $ancestor = $parentDef['parent'];
        while ($ancestor) {
            $ancestorDef = EntityRegistry::get($ancestor['entity']);
            Access::authorize($request->user(), $ancestorDef['module'], 'view');
            $ancestor = $ancestorDef['parent'];
        }
        $record = Access::query($parentEntity, $request->user())->findOrFail($parentId);

        return [$parent['key'] => $record->id];
    }

    public function serialize(string $entity, Record $record): array
    {
        $data = $record->attributesToArray();
        if ($entity === 'companies') {
            $record->loadMissing(['contacts' => fn ($query) => $query->where('status', true)->where('is_primary', true), 'emails' => fn ($query) => $query->where('status', true)->where('is_primary', true), 'addresses' => fn ($query) => $query->where('status', true)->where('is_primary', true)]);
            $data['primary_contact_number'] = $record->contacts->first()?->number;
            $data['primary_email'] = $record->emails->first()?->email;
            $data['primary_address'] = $record->addresses->first()?->address_line_1;
            $record->loadMissing('parentCompany:id,name');
            $data['parent_company_name'] = $record->parentCompany?->name;
        }
        if ($entity === 'people') {
            $record->loadMissing('city.country', 'linkedPeople', 'associations.company', 'associations.classifications.businessType');
            $activeAssociations = $record->associations->filter(fn (PersonCompany $association): bool => (bool) $association->status && (bool) $association->company?->status);
            $data['company_names'] = $activeAssociations->map(fn (PersonCompany $association): string => $association->company->name)->unique()->sort()->values()->all();
            $data['companies'] = $activeAssociations
                ->sortBy(fn (PersonCompany $association): string => mb_strtolower($association->company->name))
                ->map(fn (PersonCompany $association): array => [
                    'id' => $association->company_id,
                    'name' => $association->company->name,
                    'roles' => $association->classifications->filter(fn (PersonClassification $role): bool => (bool) $role->status)->sortBy('id')->map(fn (PersonClassification $role): array => [
                        'id' => $role->id,
                        'business_type_id' => $role->business_type_id,
                        'name' => $role->businessType?->name ?? 'Unavailable role',
                    ])->values()->all(),
                ])->values()->all();
            $data['linked_people'] = $record->linkedPeople->map(fn (Person $linked): array => ['id' => $linked->id, 'name' => $linked->name, 'status' => (bool) $linked->status])->values()->all();
            $data['linked_person_ids'] = $record->linkedPeople->pluck('id')->all();
            $data['display_name'] = $record->displayName();
            $data['city_name'] = $record->city?->name;
            $record->loadMissing('bankOfficers.bank', 'bankOfficers.branch');
            $data['is_bank_officer'] = $record->bankOfficers->isNotEmpty();
            $data['bank_roles'] = request()->user()?->permits('banks.view') ? $record->bankOfficers->sortBy(fn ($officer): string => mb_strtolower((string) $officer->bank?->name))->map(fn ($officer): array => FieldAccess::strip(request()->user(), 'officers', [
                'id' => $officer->id,
                'bank_id' => $officer->bank_id,
                'bank_name' => $officer->bank?->name,
                'bank_branch_id' => $officer->bank_branch_id,
                'branch_name' => $officer->branch?->name ?? 'Bank-wide',
                'designation' => $officer->designation,
                'person_contact_id' => $officer->person_contact_id,
                'contact_number' => $officer->contact_number,
                'contact_number_2' => $officer->contact_number_2,
                'contact_number_3' => $officer->contact_number_3,
                'email' => $officer->email,
                'status' => (bool) $officer->status,
                'version' => $officer->version,
            ]))->values()->all() : [];
        }
        if ($entity === 'godowns') {
            $record->loadMissing('city.country', 'companies');
            $data['country_id'] = $record->city?->country_id;
            $data['country_name'] = $record->city?->country?->name;
            $data['city_name'] = $record->city?->name;
            $data['company_ids'] = $record->companies->pluck('id')->all();
            $data['companies'] = $record->companies->map(fn ($company): array => ['id' => $company->id, 'name' => $company->name, 'status' => (bool) $company->status])->values()->all();
        }
        if ($entity === 'ports') {
            $record->loadMissing('country', 'otherCountry', 'city', 'godown');
            $data['country_name'] = $record->country?->name;
            $data['other_country_name'] = $record->otherCountry?->name;
            $data['city_name'] = $record->city?->name;
            $data['godown_name'] = $record->godown?->name;
        }
        if ($entity === 'trade-parties') {
            $record->loadMissing(TradeParty::DETAIL_RELATIONS);
            $company = $record->company ? self::tradePartyCompany($record->company) : null;
            $data['company'] = $company;
            $data['company_name'] = $company['name'] ?? null;
            $data['country_name'] = $company['country_name'] ?? null;
            $data['telephone'] = $company['contact_number'] ?? null;
            $data['owner_name'] = $company['owners'][0]['name'] ?? null;
        }
        if ($entity === 'banks') {
            $record->loadMissing('country');
            $data['country_name'] = $record->country?->name;
        }
        if ($entity === 'branches') {
            $record->loadMissing(['city.country', 'contacts' => fn ($query) => $query->where('status', true)->orderByDesc('is_primary')->orderBy('id')]);
            $data['primary_contact_number'] = $record->contacts->first()?->number;
            $data['country_id'] = $record->city->country_id;
            $data['country_name'] = $record->city->country?->name;
            $data['city_name'] = $record->city->name;
        }
        if ($entity === 'officers') {
            $record->loadMissing('person.linkedPeople', 'branch');
            $data['person_name'] = $record->person?->displayName();
            $data['branch_name'] = $record->branch?->name ?? 'Bank-wide';
        }
        if ($entity === 'company-addresses') {
            $data['name'] = $record->title.' — '.$record->address_line_1;
        }
        if ($entity === 'accounts' || $entity === 'bank-accounts') {
            $record->loadMissing('branch.bank', 'branch.city.country', 'company', 'companyAddress', 'person.linkedPeople', 'secondPerson.linkedPeople', 'thirdPerson.linkedPeople');
            $data['company_name'] = $record->company?->name;
            $data['company_address_title'] = $record->companyAddress?->title;
            $data['company_address'] = $record->companyAddress ? trim($record->companyAddress->address_line_1.' '.$record->companyAddress->address_line_2) : null;
            $data['person_name'] = $record->person?->displayName();
            $data['second_person_name'] = $record->secondPerson?->displayName();
            $data['third_person_name'] = $record->thirdPerson?->displayName();
            $branch = $record->branch;
            $data += ['bank_id' => $branch?->bank_id, 'country_id' => $branch?->city?->country_id, 'city_id' => $branch?->city_id, 'country_name' => $branch?->city?->country?->name, 'bank_name' => $branch?->bank?->name, 'bank_code' => $branch?->bank?->bank_code, 'swift_code' => $branch?->bank?->swift_code, 'city_name' => $branch?->city?->name, 'branch_name' => $branch?->name, 'branch_code' => $branch?->branch_code];
        }
        if ($entity === 'cheques') {
            $data += ChequeAlerts::describe($record);
            $data['clearing_type'] = $record->currentClearingType();
        }
        if ($entity === 'cash-accounts') {
            $record->loadMissing('company:id,name', 'city:id,name');
            $data['company_name'] = $record->company?->name;
            $data['city_name'] = $record->city?->name;
        }
        if ($entity === 'cash-entries') {
            $record->loadMissing(CashEntry::DETAIL_RELATIONS);
            $data['cash_account_name'] = $record->cashAccount?->name;
            $data['currency'] = $record->cashAccount?->currency;
            $data['to_cash_account_name'] = $record->toCashAccount?->name;
            $data['person_name'] = $record->person?->displayName();
            $data['person_bank_account_name'] = Vouchers::accountLabel($record->bankAccount);
            $data['expense_category_name'] = $record->expenseCategory?->name;
            $data['entered_by'] = $record->creator?->name;
        }
        if ($entity === 'associations') {
            $data['company_name'] = $record->company?->name;
        }
        if ($entity === 'classifications') {
            $data['business_type_name'] = $record->businessType?->name;
        }
        if ($entity === 'person-markas') {
            $data['marka_code'] = $record->marka?->status ? $record->marka->code : null;
            $data['marka_description'] = $record->marka?->status ? $record->marka->description : null;
        }

        return FieldAccess::strip(request()->user(), $entity, $data);
    }

    /**
     * A trade party's company as forms that use the party (such as the IFI form) fill it in: the company's details,
     * its primary address, its active contact numbers and emails, and its active owners with their details from
     * People (in display order). Company, owner and people fields hidden from the user stay hidden.
     *
     * @return array{id: int, code: ?string, name: ?string, short_name: ?string, type: ?string, ntn: ?string, strn: ?string, weboc_id: ?string, psw_id: ?string, website: ?string, address: ?string, country_name: ?string, city_name: ?string, postal_code: ?string, contact_number: ?string, fax_number: ?string, email: ?string, contacts: list<array{title: string, number: string}>, emails: list<array{title: string, email: string}>, owners: list<array{person_id: ?int, name: ?string, designation: ?string, ownership_percentage: ?string, cnic: ?string, passport_number: ?string, mobile: ?string, email: ?string}>, status: bool}
     */
    public static function tradePartyCompany(Company $company): array
    {
        $user = request()->user();
        $inOrder = fn (Collection $items): Collection => $items->where('status', true)->sortBy([['is_primary', 'desc'], ['display_sequence', 'asc'], ['id', 'asc']])->values();
        $address = $inOrder($company->addresses)->first();
        $contacts = $inOrder($company->contacts);
        $emails = $inOrder($company->emails);
        $hiddenCompany = FieldAccess::hiddenKeys($user, 'companies');
        $hiddenOwner = FieldAccess::hiddenKeys($user, 'company-owners');
        $hiddenPerson = FieldAccess::hiddenKeys($user, 'people');
        $details = [
            'id' => $company->id, 'code' => $company->code, 'name' => $company->name, 'short_name' => $company->short_name, 'type' => $company->type,
            'ntn' => $company->ntn, 'strn' => $company->strn, 'weboc_id' => $company->weboc_id, 'psw_id' => $company->psw_id, 'website' => $company->website,
            'address' => filled($company->address) ? $company->address : ($address ? trim($address->address_line_1.' '.$address->address_line_2) : null),
            'country_name' => $address?->country?->name, 'city_name' => $address?->city?->name, 'postal_code' => $address?->postal_code,
            'contact_number' => filled($company->contact_number) ? $company->contact_number : $contacts->first()?->number,
            'fax_number' => $company->fax_number, 'email' => $emails->first()?->email,
            'contacts' => $contacts->map(fn (CompanyContact $contact): array => ['title' => $contact->title, 'number' => $contact->number])->all(),
            'emails' => $emails->map(fn (CompanyEmail $email): array => ['title' => $email->title, 'email' => $email->email])->all(),
            'status' => (bool) $company->status,
        ];
        foreach (['code', 'name', 'short_name', 'type', 'ntn', 'strn', 'weboc_id', 'psw_id', 'website', 'address', 'contact_number', 'fax_number'] as $key) {
            if (in_array($key, $hiddenCompany, true)) {
                $details[$key] = null;
            }
        }
        $details['owners'] = $company->owners->where('status', true)->sortBy([['display_sequence', 'asc'], ['id', 'asc']])->values()->map(function (CompanyOwner $owner) use ($hiddenOwner, $hiddenPerson): array {
            $person = $owner->person;
            $personContacts = $person?->contacts->where('status', true)->sortBy([['display_sequence', 'asc'], ['id', 'asc']]) ?? collect();
            $details = [
                'person_id' => $owner->person_id,
                'name' => $person && ! in_array('name', $hiddenPerson, true) ? $person->name : $owner->name,
                'designation' => $owner->designation, 'ownership_percentage' => $owner->ownership_percentage,
                'cnic' => $person && ! in_array('cnic', $hiddenPerson, true) ? ($person->cnic ?? $owner->cnic) : $owner->cnic,
                'passport_number' => in_array('passport_number', $hiddenPerson, true) ? null : $person?->passport_number,
                'mobile' => $personContacts->first(fn (PersonContact $contact): bool => filled($contact->mobile))?->mobile,
                'email' => $personContacts->first(fn (PersonContact $contact): bool => filled($contact->email))?->email,
            ];
            foreach (['person_id', 'name', 'designation', 'ownership_percentage', 'cnic'] as $key) {
                if (in_array($key, $hiddenOwner, true)) {
                    $details[$key] = null;
                }
            }

            return $details;
        })->all();

        return $details;
    }

    /**
     * Limits records to those of a parent. A bank account belongs to every person linked to it, so a joint account
     * shows under each of its holders.
     *
     * @param  array<string, int>  $parent
     */
    public static function withinParent(Builder $query, string $entity, array $parent): Builder
    {
        if ($entity !== 'accounts' || $parent === []) {
            return $query->where($parent);
        }

        return $query->where(function (Builder $account) use ($parent): void {
            foreach (PersonBankAccount::LINKED_PEOPLE as $key) {
                $account->orWhere($key, $parent['person_id']);
            }
        });
    }

    public function save(Request $request, string $entity, ?int $id, array $parent): Record
    {
        $definition = EntityRegistry::get($entity);
        Access::authorize($request->user(), $definition['module'], $id ? 'update' : 'create');
        abort_if($definition['parent'] && ! $parent, 422, 'Use the parent resource to save a child record.');

        return DB::transaction(function () use ($request, $entity, $id, $parent, $definition) {
            DB::table('record_locks')->where('name', 'company_defaults')->lockForUpdate()->first();
            $record = $id ? self::withinParent(Access::query($entity, $request->user()), $entity, $parent)->lockForUpdate()->findOrFail($id) : null;
            $input = CanonicalOptions::record($entity, $request->all());
            $officerOptions = null;
            if ($entity === 'officers') {
                $officerOptions = BankOfficerPeople::takeOptions($input);
                if ($officerOptions['new_person_name'] !== null && empty($input['person_id'])) {
                    $input['person_id'] = BankOfficerPeople::createPerson($request->user(), $officerOptions['new_person_name'], $officerOptions['allow_duplicate_person'], $input);
                    $officerOptions['contact_chosen'] = false;
                }
            }
            if ($entity === 'people' && ! empty($input['cnic'])) {
                $input['cnic'] = preg_replace('/[\s-]+/', '', $input['cnic']);
            }
            if ($entity === 'branches' && empty($input['country_id'])) {
                $bankId = $parent['bank_id'] ?? ($record ? $record->bank_id : null);
                if ($bankId) {
                    $bank = Bank::find($bankId);
                    if ($bank && $bank->country_id) {
                        $input['country_id'] = $bank->country_id;
                    }
                }
            }
            $rules = [];
            foreach ($definition['fields'] as $key => $field) {
                $type = $field['type'] ?? 'text';
                $rules[$key] = [($field['required'] ?? false) ? 'required' : 'nullable'];
                if ($type === 'boolean') {
                    $rules[$key] = ['sometimes', 'boolean'];
                } elseif ($type === 'number') {
                    $rules[$key][] = 'integer';
                    $rules[$key][] = 'min:'.($field['min'] ?? 0);
                    $rules[$key][] = 'max:2147483647';
                } elseif ($type === 'money') {
                    $rules[$key][] = 'regex:/^-?\d{1,17}(\.\d{1,2})?$/';
                } elseif ($type === 'date') {
                    $rules[$key][] = 'date_format:Y-m-d';
                } elseif ($type === 'list') {
                    $rules[$key][] = 'array';
                    $rules[$key][] = 'max:30';
                    $rules[$key.'.*'] = ['required', 'string', 'max:50'];
                    if (isset($field['options'])) {
                        $rules[$key][] = 'min:'.(($field['required'] ?? false) ? 1 : 0);
                        $rules[$key.'.*'] = ['required', 'string', 'distinct', Rule::in($field['options'])];
                    }
                } elseif ($type === 'reference') {
                    $ref = EntityRegistry::get($field['entity']);
                    $table = (new $ref['model'])->getTable();
                    $rules[$key][] = 'integer';
                    $rules[$key][] = Rule::exists($table, 'id')->whereNull('deleted_at');
                } else {
                    $rules[$key][] = 'string';
                    $rules[$key][] = 'max:'.($field['max'] ?? 255);
                    if (in_array($type, ['email', 'url'], true)) {
                        $rules[$key][] = $type === 'url' ? 'url:http,https' : 'email:rfc';
                    }
                }
                if ($field['unique'] ?? false) {
                    $unique = Rule::unique((new $definition['model'])->getTable(), $key)->ignore($id);
                    if ($entity === 'countries' && $key === 'name') {
                        $unique->withoutTrashed();
                    }
                    $rules[$key][] = $unique;
                }
            }
            if ($entity === 'accounts' || $entity === 'bank-accounts') {
                foreach (PersonBankAccount::CNICS as $cnic) {
                    if (! empty($input[$cnic]) && is_string($input[$cnic])) {
                        $input[$cnic] = preg_replace('/[\s-]+/', '', $input[$cnic]);
                    }
                    $rules[$cnic][] = 'regex:/^[0-9]{13}$/';
                }
            }
            if ($entity === 'company-owners') {
                if (! empty($input['cnic'])) {
                    $input['cnic'] = preg_replace('/[\\s-]+/', '', $input['cnic']);
                }
                $rules['cnic'][] = 'regex:/^[0-9]{13}$/';
            }
            if ($entity === 'companies') {
                foreach (['weboc_password', 'psw_password', 'portal_password'] as $password) {
                    $rules[$password] = ['prohibited'];
                }
            }
            if ($entity === 'sub-items') {
                foreach (['carry_rate', 'mall_rate'] as $rate) {
                    if (array_key_exists($rate, $input) && ($input[$rate] === null || $input[$rate] === '')) {
                        $input[$rate] = '0';
                    }
                    $rules[$rate][] = 'not_regex:/^-/';
                }
            }
            if ($entity === 'people') {
                $rules['cnic'][] = 'regex:/^[0-9]{13}$/';
                $rules['date_of_birth'][] = 'before_or_equal:today';
                $rules['employee'] = ['sometimes', 'array:type_ids,version'];
                $rules['employee.type_ids'] = ['present_with:employee', 'array', 'max:100'];
                $rules['employee.type_ids.*'] = ['integer', 'distinct', Rule::exists('employee_types', 'id')->whereNull('deleted_at')->where('status', true)];
                $rules['employee.version'] = ['present_with:employee', 'integer', 'min:0'];
                $rules['linked_person_ids'] = ['sometimes', 'array', 'max:50'];
                $rules['linked_person_ids.*'] = ['integer', 'distinct', Rule::exists('people', 'id')->whereNull('deleted_at'), Rule::notIn(array_filter([$id]))];
            }
            if ($entity === 'godowns') {
                $rules['company_ids'] = ['sometimes', 'array', 'max:100'];
                $rules['company_ids.*'] = ['integer', 'distinct', Rule::exists('companies', 'id')->whereNull('deleted_at')];
            }
            $kept = $this->applyFieldRules($request, $entity, $definition, $record, $input, $rules);
            if ($id) {
                $rules['version'] = ['required', 'integer'];
            }
            $data = Validator::make($input, $rules, ['carry_rate.not_regex' => 'Carry rate can\'t be negative.', 'mall_rate.not_regex' => 'Mall rate can\'t be negative.'])->validate() + $kept;
            if ($record && $record->version !== (int) $data['version']) {
                abort(409, 'This record changed after you opened it. Reload and review before saving.');
            }
            unset($data['version']);
            $employee = $data['employee'] ?? null;
            $linkedPersonIds = array_key_exists('linked_person_ids', $data) ? array_map('intval', $data['linked_person_ids']) : null;
            $godownLinks = $entity === 'godowns' ? [
                'company_ids' => array_key_exists('company_ids', $data) ? array_map('intval', $data['company_ids']) : null,
            ] : null;
            unset($data['employee'], $data['linked_person_ids'], $data['company_ids']);
            if ($entity === 'people' && ($employee !== null || (array_key_exists('is_employee', $data) && (bool) $data['is_employee'] !== (bool) $record?->is_employee))) {
                Access::authorize($request->user(), 'employee-details', $record && EmployeeProfile::where('person_id', $record->id)->exists() ? 'update' : 'create');
            }
            foreach ($definition['fields'] as $key => $field) {
                if (($field['immutable'] ?? false) && $record && ($data[$key] ?? null) !== $record->getAttribute($key)) {
                    DomainRules::fail($key, 'This code cannot be changed after creation.');
                }
                if (($field['type'] ?? '') === 'reference' && ! empty($data[$key])) {
                    $ref = EntityRegistry::get($field['entity']);
                    Access::lookup($request->user(), $ref['module']);
                    $selected = Access::query($field['entity'], $request->user())->findOrFail($data[$key]);
                    if (! VisibleRecords::apply(Access::query($field['entity'], $request->user()), $field['entity'])->whereKey($selected->id)->exists() && (! $record || (int) $record->getAttribute($key) !== (int) $data[$key])) {
                        DomainRules::fail($key, 'Select an active record.');
                    }
                }
            }
            if (! $id && $definition['parent']) {
                $parentDef = EntityRegistry::get($definition['parent']['entity']);
                $parentRecord = $parentDef['model']::findOrFail(array_values($parent)[0]);
                if (! VisibleRecords::apply($parentDef['model']::query(), $definition['parent']['entity'])->whereKey($parentRecord->id)->exists()) {
                    DomainRules::fail('record', 'Activate the parent before adding related records.');
                }
            }
            $data = array_merge($data, $record && $entity === 'accounts' ? ['person_id' => $record->getAttribute('person_id')] : $parent);
            DomainRules::check($entity, $data, $record, $request->user());
            if ($officerOptions !== null) {
                $data['person_contact_id'] = BankOfficerPeople::syncContact($request->user(), $record, $data, $officerOptions);
            }
            if ($entity === 'countries') {
                $data['display_sequence'] = CountryOrder::prepare($record, isset($data['display_sequence']) ? (int) $data['display_sequence'] : null);
            } elseif (array_key_exists('display_sequence', $definition['fields'])) {
                $scope = DisplayOrder::scope($definition['model']);
                $data['display_sequence'] = DisplayOrder::place($definition['model'], $record, $scope ? ($data[$scope] ?? $record?->getAttribute($scope)) : null, isset($data['display_sequence']) ? (int) $data['display_sequence'] : null);
            }
            foreach ($definition['fields'] as $key => $field) {
                if ($field['virtual'] ?? false) {
                    unset($data[$key]);
                }
            }
            $before = $record?->toArray() ?? [];
            if ($entity === 'people' && $record) {
                $before['linked_person_ids'] = $record->linkedPeople()->pluck('people.id')->all();
            }
            if ($record instanceof Godown) {
                $before += $this->godownLinkIds($record);
            }
            $record ??= new $definition['model'];
            $record->fill($data);
            if ($id) {
                $record->version++;
            }
            $record->save();
            if ($definition['prefix'] && ! $record->code) {
                $record->code = $definition['prefix'].'-'.str_pad((string) $record->id, 6, '0', STR_PAD_LEFT);
                $record->save();
            }
            if ($record instanceof Godown && $godownLinks !== null && array_filter($godownLinks, fn (?array $ids): bool => $ids !== null) !== []) {
                $this->syncGodownLinks($request, $record, $godownLinks, $before);
            }
            if ($entity === 'people' && $linkedPersonIds !== null) {
                $this->syncLinkedPeople($request, $record, $linkedPersonIds, $before['linked_person_ids'] ?? []);
            }
            if ($entity === 'people' && $employee !== null) {
                $record->refresh();
                if (! $record->is_employee) {
                    DomainRules::fail('employee.type_ids', 'Mark this person as an Employee before assigning employee types.');
                }
                if (! $record->status) {
                    DomainRules::fail('employee.type_ids', 'Activate the person before assigning employee types.');
                }
                $profile = EmployeeProfile::where('person_id', $record->id)->lockForUpdate()->first();
                abort_if(($profile?->version ?? 0) !== (int) $employee['version'], 409, 'Employee details changed. Reload and review before saving.');
                $beforeEmployee = $profile?->load('types')->toArray() ?? [];
                $retainedTypes = $profile?->types()->where('employee_types.status', false)->pluck('employee_types.id')->all() ?? [];
                $profile ??= new EmployeeProfile(['person_id' => $record->id, 'version' => 0]);
                $profile->version++;
                $profile->save();
                $profile->types()->sync(array_unique([...$retainedTypes, ...$employee['type_ids']]));
                Audit::record($beforeEmployee ? 'update' : 'create', 'employee-details', $profile->id, $beforeEmployee, $profile->load('types')->toArray());
            }
            $after = $record->toArray();
            if ($entity === 'people') {
                $after['linked_person_ids'] = $record->linkedPeople()->pluck('people.id')->all();
            }
            if ($record instanceof Godown) {
                $after += $this->godownLinkIds($record);
            }
            Audit::record($id ? 'update' : 'create', $entity, $record->id, $before, $after, $this->companyId($entity, $record), $record->name ?? $record->code);
            if ($record instanceof PersonContact) {
                BankOfficerPeople::syncOfficers($request->user(), $record);
            }

            return $record->refresh();
        }, 3);
    }

    /**
     * Applies the user's field rules to a save. Fields the user can only read or cannot see keep their stored value
     * (a new record gets the field's default), and their rules are left out of validation.
     *
     * - Sending a different value for a read-only field is refused with "You can't change {label}".
     * - A value sent for a hidden field is ignored, because the form never had the stored value to send back.
     * - A new record can't be added when a required field is read-only or hidden for the user.
     *
     * @param  array<string, mixed>  $definition
     * @param  array<string, mixed>  $input
     * @param  array<string, mixed>  $rules
     * @return array<string, mixed> the stored values of the fields that were kept, for the form's own checks
     */
    private function applyFieldRules(Request $request, string $entity, array $definition, ?Record $record, array &$input, array &$rules): array
    {
        $kept = [];
        foreach (FieldAccess::for($request->user(), $entity) as $key => $access) {
            $field = $definition['fields'][$key] ?? null;
            if (! $field || ($field['virtual'] ?? false)) {
                continue;
            }
            if (! $record && ($field['required'] ?? false)) {
                DomainRules::fail($key, 'You can\'t add records here, because '.$field['label'].' is '.($access === FieldAccess::HIDDEN ? 'hidden' : 'read-only').' for you.');
            }
            $stored = $record ? $record->getAttribute($key) : ($field['default'] ?? null);
            if ($access === FieldAccess::READ && array_key_exists($key, $input) && ! FieldAccess::same($input[$key], $stored, $field)) {
                DomainRules::fail($key, 'You can\'t change '.$field['label'].'.');
            }
            unset($input[$key], $rules[$key], $rules[$key.'.*']);
            if ($record) {
                $kept[$key] = $stored;
            }
        }

        return $kept;
    }

    /**
     * Replaces the parties a person is linked to. A newly added link must be an active person the user can see;
     * links kept from before stay even if that person was deactivated since.
     *
     * @param  list<int>  $linkedPersonIds
     * @param  list<int>  $previousIds
     */
    private function syncLinkedPeople(Request $request, Person $person, array $linkedPersonIds, array $previousIds): void
    {
        $added = array_values(array_diff($linkedPersonIds, $previousIds));
        if ($added !== []) {
            $visible = VisibleRecords::apply(Access::query('people', $request->user()), 'people')->whereKey($added)->count();
            if ($visible !== count($added)) {
                DomainRules::fail('linked_person_ids', 'Select active people to link.');
            }
        }
        $person->linkedPeople()->sync($linkedPersonIds);
        $person->unsetRelation('linkedPeople');
    }

    /**
     * The companies a godown is linked to, for the audit history.
     *
     * @return array{company_ids: list<int>}
     */
    private function godownLinkIds(Godown $godown): array
    {
        return [
            'company_ids' => $godown->companies()->pluck('companies.id')->all(),
        ];
    }

    /**
     * Replaces the companies a godown is linked to. Newly added links must be active; links kept from before stay even
     * if they were deactivated.
     *
     * @param  array{company_ids: list<int>|null}  $links
     * @param  array<string, mixed>  $before
     */
    private function syncGodownLinks(Request $request, Godown $godown, array $links, array $before): void
    {
        $companyIds = $links['company_ids'] ?? ($before['company_ids'] ?? []);
        if ($companyIds !== []) {
            Access::lookup($request->user(), 'companies');
        }
        $addedCompanies = array_values(array_diff($companyIds, $before['company_ids'] ?? []));
        if ($addedCompanies !== [] && VisibleRecords::apply(Access::query('companies', $request->user()), 'companies')->whereKey($addedCompanies)->count() !== count($addedCompanies)) {
            DomainRules::fail('company_ids', 'Select active companies only.');
        }
        $godown->companies()->sync($companyIds);
        $godown->unsetRelation('companies');
    }

    public function delete(Request $request, string $entity, int $id, array $parent): void
    {
        $definition = EntityRegistry::get($entity);
        Access::authorize($request->user(), $definition['module'], 'delete');
        abort_if($definition['parent'] && ! $parent, 422, 'Use the parent resource to delete a child record.');
        DB::transaction(function () use ($request, $entity, $id, $parent) {
            DB::table('record_locks')->where('name', 'company_defaults')->lockForUpdate()->first();
            $record = self::withinParent(Access::query($entity, $request->user()), $entity, $parent)->lockForUpdate()->findOrFail($id);
            $request->validate(['version' => 'required|integer']);
            abort_if($record->version !== (int) $request->input('version'), 409, 'Record changed. Reload before deleting.');
            DomainRules::assertDeletable($entity, $record);
            $before = $record->toArray();
            if ($record instanceof Godown) {
                $before += $this->godownLinkIds($record);
            }
            $record->version++;
            $record->save();
            $record->delete();
            if ($record instanceof Godown) {
                $record->companies()->detach();
            }
            Audit::record('delete', $entity, $id, $before, [], $this->companyId($entity, $record), $record->name ?? $record->code);
            if ($record instanceof PersonContact) {
                BankOfficerPeople::unlinkContact($record->id);
            }
        });
    }

    /**
     * Brings back a deleted record, as a revert of its deletion. It needs the right to add records to the form. The
     * parent must still exist and no other record may have taken its unique values meanwhile. A godown gets back the
     * companies it was linked to, where they still exist.
     *
     * @param  array<string, mixed>  $snapshot  the record as it was when deleted
     */
    public function restore(Request $request, string $entity, int $id, array $snapshot = []): Record
    {
        $definition = EntityRegistry::get($entity);
        Access::authorize($request->user(), $definition['module'], 'create');

        return DB::transaction(function () use ($request, $entity, $id, $snapshot, $definition): Record {
            DB::table('record_locks')->where('name', 'company_defaults')->lockForUpdate()->first();
            $record = Access::query($entity, $request->user())->onlyTrashed()->lockForUpdate()->find($id)
                ?? DomainRules::fail('record', 'This record is not deleted any more, so there is nothing to restore.');
            if ($definition['parent']) {
                $parentDefinition = EntityRegistry::get($definition['parent']['entity']);
                if (! $parentDefinition['model']::whereKey($record->getAttribute($definition['parent']['key']))->exists()) {
                    DomainRules::fail('record', 'The record this belonged to was deleted. Restore that first.');
                }
            }
            foreach ($definition['fields'] as $key => $field) {
                $value = $record->getAttribute($key);
                if (($field['unique'] ?? false) && $value !== null && $definition['model']::where($key, $value)->whereKeyNot($id)->exists()) {
                    DomainRules::fail($key, 'Another record now uses this '.mb_strtolower($field['label'] ?? $key).', so this one can\'t be restored.');
                }
            }
            if ($entity === 'cities' || $entity === 'branches') {
                DomainRules::assertNoDuplicateCodes($entity, $record->getAttributes(), $record->id);
            }
            if ($record instanceof CashEntry) {
                CashRules::assertDateOpen($record, 'restored');
            }
            if ($entity !== 'countries' && array_key_exists('display_sequence', $definition['fields'])) {
                $scope = DisplayOrder::scope($definition['model']);
                $record->display_sequence = DisplayOrder::place($definition['model'], $record, $scope ? $record->getAttribute($scope) : null, max(1, (int) $record->display_sequence));
            }
            $record->restore();
            $record->version++;
            try {
                $record->save();
            } catch (UniqueConstraintViolationException) {
                DomainRules::fail('record', 'Another record now uses the same values, so this one can\'t be restored.');
            }
            if ($record instanceof Godown) {
                $record->companies()->sync(Company::whereKey($snapshot['company_ids'] ?? [])->pluck('id'));
            }
            $after = $record->toArray();
            if ($record instanceof Godown) {
                $after += $this->godownLinkIds($record);
            }
            Audit::record('restore', $entity, $id, [], $after, $this->companyId($entity, $record), $record->name ?? $record->code);

            return $record->refresh();
        });
    }

    public function companyId(string $entity, Record $record): ?int
    {
        return match ($entity) {
            'companies' => $record->id,'associations','company-contacts','company-emails','company-addresses','company-owners','accounts','bank-accounts' => $record->company_id,'classifications' => PersonCompany::find($record->person_company_id)?->company_id,'cheques' => $record->companyId(),'cash-accounts' => $record->company_id,'cash-entries' => $record->cashAccount?->company_id,default => null
        };
    }
}
