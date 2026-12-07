<?php

namespace App\Modules\Shared;

use App\Models\Bank;
use App\Models\EmployeeProfile;
use App\Models\Godown;
use App\Models\Person;
use App\Models\PersonClassification;
use App\Models\PersonCompany;
use App\Models\Record;
use App\Modules\Access\Access;
use Illuminate\Http\Request;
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
        }
        if ($entity === 'godowns') {
            $record->loadMissing('city.country', 'companies', 'subCompanies.company');
            $data['country_id'] = $record->city?->country_id;
            $data['country_name'] = $record->city?->country?->name;
            $data['city_name'] = $record->city?->name;
            $data['company_ids'] = $record->companies->pluck('id')->all();
            $data['companies'] = $record->companies->map(fn ($company): array => ['id' => $company->id, 'name' => $company->name, 'status' => (bool) $company->status])->values()->all();
            $data['sub_company_ids'] = $record->subCompanies->pluck('id')->all();
            $data['sub_companies'] = $record->subCompanies->map(fn ($subCompany): array => [
                'id' => $subCompany->id, 'name' => $subCompany->name, 'company_id' => $subCompany->company_id, 'company_name' => $subCompany->company?->name, 'status' => (bool) $subCompany->status,
            ])->values()->all();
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
            $record->loadMissing('branch.bank', 'branch.city.country', 'company', 'companyAddress', 'person.linkedPeople');
            $data['company_name'] = $record->company?->name;
            $data['company_address_title'] = $record->companyAddress?->title;
            $data['company_address'] = $record->companyAddress ? trim($record->companyAddress->address_line_1.' '.$record->companyAddress->address_line_2) : null;
            $data['person_name'] = $record->person?->displayName();
            $branch = $record->branch;
            $data += ['bank_id' => $branch?->bank_id, 'country_id' => $branch?->city?->country_id, 'city_id' => $branch?->city_id, 'country_name' => $branch?->city?->country?->name, 'bank_name' => $branch?->bank?->name, 'bank_code' => $branch?->bank?->bank_code, 'city_name' => $branch?->city?->name, 'branch_name' => $branch?->name, 'branch_code' => $branch?->branch_code];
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

        return $data;
    }

    public function save(Request $request, string $entity, ?int $id, array $parent): Record
    {
        $definition = EntityRegistry::get($entity);
        Access::authorize($request->user(), $definition['module'], $id ? 'update' : 'create');
        abort_if($definition['parent'] && ! $parent, 422, 'Use the parent resource to save a child record.');

        return DB::transaction(function () use ($request, $entity, $id, $parent, $definition) {
            DB::table('record_locks')->where('name', 'company_defaults')->lockForUpdate()->first();
            $record = $id ? Access::query($entity, $request->user())->where($parent)->lockForUpdate()->findOrFail($id) : null;
            $input = CanonicalOptions::record($entity, $request->all());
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
                foreach (['account_holder_cnic', 'authorized_signatory_cnic'] as $cnic) {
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
                $rules['sub_company_ids'] = ['sometimes', 'array', 'max:200'];
                $rules['sub_company_ids.*'] = ['integer', 'distinct', Rule::exists('sub_companies', 'id')->whereNull('deleted_at')];
            }
            if ($id) {
                $rules['version'] = ['required', 'integer'];
            }
            $data = Validator::make($input, $rules)->validate();
            if ($record && $record->version !== (int) $data['version']) {
                abort(409, 'This record changed after you opened it. Reload and review before saving.');
            }
            unset($data['version']);
            $employee = $data['employee'] ?? null;
            $linkedPersonIds = array_key_exists('linked_person_ids', $data) ? array_map('intval', $data['linked_person_ids']) : null;
            $godownLinks = $entity === 'godowns' ? [
                'company_ids' => array_key_exists('company_ids', $data) ? array_map('intval', $data['company_ids']) : null,
                'sub_company_ids' => array_key_exists('sub_company_ids', $data) ? array_map('intval', $data['sub_company_ids']) : null,
            ] : null;
            unset($data['employee'], $data['linked_person_ids'], $data['company_ids'], $data['sub_company_ids']);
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
            $data = array_merge($data, $parent);
            DomainRules::check($entity, $data, $record, $request->user());
            if ($entity === 'countries') {
                $data['display_sequence'] = CountryOrder::prepare($record, isset($data['display_sequence']) ? (int) $data['display_sequence'] : null);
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

            return $record->refresh();
        }, 3);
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
     * The companies and sub-companies a godown is linked to, for the audit history.
     *
     * @return array{company_ids: list<int>, sub_company_ids: list<int>}
     */
    private function godownLinkIds(Godown $godown): array
    {
        return [
            'company_ids' => $godown->companies()->pluck('companies.id')->all(),
            'sub_company_ids' => $godown->subCompanies()->pluck('sub_companies.id')->all(),
        ];
    }

    /**
     * Replaces the companies and sub-companies a godown is linked to. Every sub-company must belong to one of the
     * linked companies. Newly added links must be active; links kept from before stay even if they were deactivated.
     *
     * @param  array{company_ids: list<int>|null, sub_company_ids: list<int>|null}  $links
     * @param  array<string, mixed>  $before
     */
    private function syncGodownLinks(Request $request, Godown $godown, array $links, array $before): void
    {
        $companyIds = $links['company_ids'] ?? ($before['company_ids'] ?? []);
        $subCompanyIds = $links['sub_company_ids'] ?? ($before['sub_company_ids'] ?? []);
        if ($companyIds !== [] || $subCompanyIds !== []) {
            Access::lookup($request->user(), 'companies');
        }
        $addedCompanies = array_values(array_diff($companyIds, $before['company_ids'] ?? []));
        if ($addedCompanies !== [] && VisibleRecords::apply(Access::query('companies', $request->user()), 'companies')->whereKey($addedCompanies)->count() !== count($addedCompanies)) {
            DomainRules::fail('company_ids', 'Select active companies only.');
        }
        $addedSubCompanies = array_values(array_diff($subCompanyIds, $before['sub_company_ids'] ?? []));
        if ($addedSubCompanies !== [] && VisibleRecords::apply(Access::query('sub-companies', $request->user()), 'sub-companies')->whereKey($addedSubCompanies)->count() !== count($addedSubCompanies)) {
            DomainRules::fail('sub_company_ids', 'Select active sub-companies only.');
        }
        if ($subCompanyIds !== [] && Access::query('sub-companies', $request->user())->whereKey($subCompanyIds)->whereNotIn('company_id', $companyIds)->exists()) {
            DomainRules::fail('sub_company_ids', 'Each sub-company must belong to one of the selected companies.');
        }
        $godown->companies()->sync($companyIds);
        $godown->subCompanies()->sync($subCompanyIds);
        $godown->unsetRelation('companies')->unsetRelation('subCompanies');
    }

    public function delete(Request $request, string $entity, int $id, array $parent): void
    {
        $definition = EntityRegistry::get($entity);
        Access::authorize($request->user(), $definition['module'], 'delete');
        abort_if($definition['parent'] && ! $parent, 422, 'Use the parent resource to delete a child record.');
        DB::transaction(function () use ($request, $entity, $id, $parent) {
            DB::table('record_locks')->where('name', 'company_defaults')->lockForUpdate()->first();
            $record = Access::query($entity, $request->user())->where($parent)->lockForUpdate()->findOrFail($id);
            $request->validate(['version' => 'required|integer']);
            abort_if($record->version !== (int) $request->input('version'), 409, 'Record changed. Reload before deleting.');
            DomainRules::assertDeletable($entity, $record);
            $before = $record->toArray();
            $record->version++;
            $record->save();
            $record->delete();
            if ($record instanceof Godown) {
                $record->companies()->detach();
                $record->subCompanies()->detach();
            }
            Audit::record('delete', $entity, $id, $before, [], $this->companyId($entity, $record), $record->name ?? $record->code);
        });
    }

    public function companyId(string $entity, Record $record): ?int
    {
        return match ($entity) {
            'companies' => $record->id,'sub-companies','associations','company-contacts','company-emails','company-addresses','company-owners','accounts','bank-accounts' => $record->company_id,'classifications' => PersonCompany::find($record->person_company_id)?->company_id,default => null
        };
    }
}
