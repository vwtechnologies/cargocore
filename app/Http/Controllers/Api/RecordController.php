<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\CashEntry;
use App\Models\TradeParty;
use App\Modules\Access\Access;
use App\Modules\Access\FieldAccess;
use App\Modules\Cheques\ChequeAlerts;
use App\Modules\Shared\EntityRegistry;
use App\Modules\Shared\RecordService;
use App\Modules\Shared\VisibleRecords;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;

class RecordController extends Controller
{
    public function __construct(private RecordService $records) {}

    public function batchClassifications(Request $request, int $association): mixed
    {
        $request->validate(['items' => 'required|array|min:1|max:30', 'items.*' => 'required|array']);
        $parent = $this->records->parent($request, 'classifications', 'associations', $association);

        return DB::transaction(function () use ($request, $parent) {
            $items = [];
            foreach ($request->input('items') as $item) {
                $child = Request::create('/', 'POST', $item);
                $child->setUserResolver(fn () => $request->user());
                $items[] = $this->records->serialize('classifications', $this->records->save($child, 'classifications', null, $parent));
            }

            return response()->json(['data' => $items], 201);
        });
    }

    public function handle(Request $request, string $entity, ?int $id = null, ?string $parentEntity = null, ?int $parentId = null): mixed
    {
        $definition = EntityRegistry::get($entity);
        $parent = $this->records->parent($request, $entity, $parentEntity, $parentId);
        if ($request->isMethod('post') || $request->isMethod('put') || $request->isMethod('patch')) {
            $record = $this->records->save($request, $entity, $id, $parent);

            return response()->json(['data' => $this->records->serialize($entity, $record)], $id ? 200 : 201);
        }
        if ($request->isMethod('delete')) {
            abort_unless($id, 404);
            $this->records->delete($request, $entity, $id, $parent);

            return response()->noContent();
        }
        if (! $id && $request->input('context') === 'lookup') {
            Access::lookup($request->user(), $definition['module']);
        } else {
            Access::authorize($request->user(), $definition['module'], 'view');
        }
        $ancestor = $definition['parent'];
        while ($ancestor) {
            $parentDefinition = EntityRegistry::get($ancestor['entity']);
            Access::authorize($request->user(), $parentDefinition['module'], 'view');
            $ancestor = $parentDefinition['parent'];
        }
        $request->validate(['context' => 'sometimes|in:management,lookup', 'include_inactive' => 'sometimes|boolean']);
        $query = RecordService::withinParent(Access::query($entity, $request->user()), $entity, $parent);
        $showsSavedRecords = ! $id && $request->boolean('include_inactive') && ($request->filled('id') || $request->filled('ids'));
        if ($request->input('context') !== 'management' && ! $showsSavedRecords) {
            VisibleRecords::apply($query, $entity);
        }
        if ($id) {
            return response()->json(['data' => $this->records->serialize($entity, $query->findOrFail($id))]);
        }
        if ($request->filled('id')) {
            $request->validate(['id' => 'integer|min:1']);
            $query->whereKey($request->integer('id'));
        }
        if ($request->filled('ids')) {
            $ids = explode(',', (string) $request->input('ids'));
            Validator::make(['ids' => $ids], ['ids' => 'array|max:100', 'ids.*' => 'integer|min:1'])->validate();
            $query->whereKey($ids);
        }
        if ($entity === 'banks' && $request->filled('country_id')) {
            $country = $request->integer('country_id');
            $query->where(fn (Builder $bank) => $bank->where('country_id', $country)->orWhere(fn (Builder $global) => $global->whereNull('country_id')->whereHas('branches', fn (Builder $branch) => VisibleRecords::apply($branch, 'branches')->whereHas('city', fn (Builder $city) => $city->where('country_id', $country)))));
        }
        $allowedFilters = ['company-contacts' => ['company_id'], 'company-emails' => ['company_id'], 'company-addresses' => ['company_id'], 'company-owners' => ['company_id', 'person_id'], 'companies' => ['id', 'parent_company_id'], 'cities' => ['country_id'], 'branches' => ['bank_id', 'city_id'], 'officers' => ['bank_id', 'bank_branch_id'], 'branch-contacts' => ['bank_branch_id'], 'associations' => ['person_id', 'company_id'], 'classifications' => ['person_company_id'], 'contacts' => ['person_id'], 'accounts' => ['person_id', 'company_id'], 'bank-accounts' => ['person_id', 'company_id', 'bank_branch_id', 'is_cheque', 'is_beneficiary', 'is_employee', 'is_company', 'is_our_account', 'is_other'], 'person-markas' => ['person_id', 'marka_id'], 'sub-items' => ['item_id'], 'cheques' => ['stage', 'party_person_id', 'bank_id', 'person_classification_id'], 'ports' => ['country_id', 'other_country_id', 'city_id', 'godown_id'], 'trade-parties' => ['company_id'], 'cash-accounts' => ['company_id', 'city_id', 'currency'], 'cash-entries' => ['cash_account_id', 'person_id', 'type', 'expense_category_id']];
        $hidden = FieldAccess::hiddenKeys($request->user(), $entity);
        foreach (array_diff($allowedFilters[$entity] ?? [], $hidden) as $filter) {
            if ($request->filled($filter)) {
                $query->where($filter, $request->input($filter));
            }
        }
        if ($entity === 'companies' && $request->boolean('main_only')) {
            $query->whereNull('parent_company_id');
        }
        if ($entity === 'bank-accounts' && $request->filled('bank_id')) {
            $query->whereHas('branch', fn (Builder $q) => $q->where('bank_id', $request->integer('bank_id')));
        }
        if ($entity === 'cheques' && $request->filled('view')) {
            $request->validate(['view' => ['string', 'in:'.implode(',', ChequeAlerts::VIEWS)]]);
            ChequeAlerts::scope($query, $request->string('view')->toString());
        }
        if ($entity === 'trade-parties' && $request->filled('party_type') && ! in_array('party_types', $hidden, true)) {
            $request->validate(['party_type' => ['string', 'in:'.implode(',', TradeParty::PARTY_TYPES)]]);
            $query->whereJsonContains('party_types', $request->string('party_type')->toString());
        }
        if ($entity === 'branches' && $request->filled('country_id')) {
            $query->whereHas('city', fn (Builder $q) => $q->where('country_id', $request->integer('country_id')));
        }
        if (! $showsSavedRecords && $request->has('status') && $request->input('status') !== '') {
            $query->where('status', $request->boolean('status'));
        }
        if ($entity === 'people' && $request->boolean('bank_officer')) {
            $query->whereHas('bankOfficers');
        }
        if ($entity === 'people' && ($request->filled('company_id') || $request->filled('business_type_id'))) {
            if ($request->filled('company_id')) {
                Access::company($request->user(), $request->integer('company_id'));
            }
            $query->whereHas('associations', function (Builder $q) use ($request) {
                VisibleRecords::apply(Access::scope($q, 'associations', $request->user()), 'associations');
                if ($request->filled('company_id')) {
                    $q->where('company_id', $request->integer('company_id'));
                }
                if ($request->filled('business_type_id')) {
                    $q->whereHas('classifications', fn (Builder $c) => VisibleRecords::apply($c, 'classifications')->where('business_type_id', $request->integer('business_type_id')));
                }
            });
        }
        $fields = array_diff(array_keys(array_filter($definition['fields'], fn ($f) => ! ($f['virtual'] ?? false) && ! in_array($f['type'] ?? 'text', ['list', 'reference'], true))), $hidden);
        if ($definition['prefix'] && ! in_array('code', $fields, true)) {
            $fields[] = 'code';
        }
        $relatedSearch = match ($entity) {
            'people' => ['linkedPeople'], 'branches' => ['city'], 'officers' => ['person', 'branch'], 'accounts' => ['branch', 'branch.bank'], 'bank-accounts' => ['branch', 'branch.bank', 'person', 'secondPerson', 'thirdPerson', 'company'], 'associations' => ['company'], 'classifications' => ['businessType'], 'godowns' => ['city'], 'ports' => ['city', 'godown', 'country', 'otherCountry'], 'trade-parties' => ['company'], 'cheques' => ['party', 'bank'], 'cash-accounts' => ['company', 'city'], 'cash-entries' => ['person', 'cashAccount', 'expenseCategory'], default => []
        };
        $relatedSort = match ($entity) {
            'branches' => ['city_name' => '(select name from cities where cities.id=bank_branches.city_id)'],
            'officers' => ['person_name' => '(select name from people where people.id=bank_officers.person_id)', 'branch_name' => '(select name from bank_branches where bank_branches.id=bank_officers.bank_branch_id)'],
            'accounts', 'bank-accounts' => ['branch_name' => '(select name from bank_branches where bank_branches.id=person_bank_accounts.bank_branch_id)', 'bank_name' => '(select banks.name from banks join bank_branches on bank_branches.bank_id=banks.id where bank_branches.id=person_bank_accounts.bank_branch_id)', 'company_name' => '(select name from companies where companies.id=person_bank_accounts.company_id)'],
            'associations' => ['company_name' => '(select name from companies where companies.id=person_companies.company_id)'],
            'classifications' => ['business_type_name' => '(select name from business_types where business_types.id=person_classifications.business_type_id)'],
            'cheques' => ['party_name' => '(select name from people where people.id=cheques.party_person_id)', 'bank_name' => '(select name from banks where banks.id=cheques.bank_id)'],
            'trade-parties' => ['company_name' => '(select name from companies where companies.id=trade_parties.company_id)'],
            'cash-accounts' => ['company_name' => '(select name from companies where companies.id=cash_accounts.company_id)', 'city_name' => '(select name from cities where cities.id=cash_accounts.city_id)'],
            'cash-entries' => ['cash_account_name' => '(select name from cash_accounts where cash_accounts.id=cash_entries.cash_account_id)', 'person_name' => '(select name from people where people.id=cash_entries.person_id)', 'expense_category_name' => '(select name from expense_categories where expense_categories.id=cash_entries.expense_category_id)'],
            'person-markas' => ['marka_code' => '(select code from markas where markas.id=person_markas.marka_id)', 'marka_description' => '(select description from markas where markas.id=person_markas.marka_id)'], default => []
        };
        $relatedField = ['cashAccount' => 'cash_account_id', 'expenseCategory' => 'expense_category_id', 'godown' => 'godown_id', 'country' => 'country_id', 'otherCountry' => 'other_country_id', 'bank' => 'bank_id', 'party' => 'party_person_id', 'city' => 'city_id', 'person' => 'person_id', 'secondPerson' => 'second_person_id', 'thirdPerson' => 'third_person_id', 'branch' => 'bank_branch_id', 'branch.bank' => 'bank_branch_id', 'company' => 'company_id', 'businessType' => 'business_type_id'];
        $relatedSearch = array_values(array_filter($relatedSearch, fn (string $relation): bool => ! in_array($relatedField[$relation] ?? null, $hidden, true)));
        $relatedSort = array_diff_key($relatedSort, array_flip($hidden));
        if ($request->filled('search')) {
            $search = mb_substr($request->string('search')->toString(), 0, 200);
            $query->where(function (Builder $q) use ($fields, $search, $relatedSearch, $entity, $hidden) {
                foreach (array_intersect($fields, ['name', 'code', 'description', 'cnic', 'email', 'phone', 'mobile', 'account_title', 'short_title', 'account_holder_name', 'iban', 'account_number', 'designation', 'label', 'title', 'number', 'address_line_1', 'address_line_2', 'postal_code', 'cheque_number']) as $field) {
                    /* A CNIC is kept as digits only, so it is found with or without its dashes. */
                    $term = $field === 'cnic' && preg_match('/^[\d\s-]*\d[\d\s-]*$/', $search) === 1 ? preg_replace('/[\s-]+/', '', $search) : $search;
                    $q->orWhere($field, 'like', '%'.addcslashes($term, '%_\\').'%');
                }
                foreach ($relatedSearch as $relation) {
                    $q->orWhereHas($relation, fn (Builder $related) => $related->where('name', 'like', '%'.addcslashes($search, '%_\\').'%'));
                }
                if ($entity === 'person-markas' && ! in_array('marka_id', $hidden, true)) {
                    $q->orWhereHas('marka', fn (Builder $related) => $related->where(fn (Builder $marka) => $marka->where('code', 'like', '%'.addcslashes($search, '%_\\').'%')->orWhere('description', 'like', '%'.addcslashes($search, '%_\\').'%')));
                }
            });
        }
        $defaultSort = array_key_exists('display_sequence', $definition['fields']) ? 'display_sequence' : 'id';
        $sort = $request->input('sort', $defaultSort);
        if (! in_array($sort, [...$fields, ...array_keys($relatedSort), $defaultSort, 'id', 'created_at'], true)) {
            $sort = $defaultSort;
        }
        $column = $relatedSort[$sort] ?? $query->getQuery()->getGrammar()->wrap($query->getModel()->qualifyColumn($sort));
        $query->orderByRaw($column.($request->input('direction') === 'desc' ? ' desc' : ' asc'));
        if ($sort !== 'id') {
            $query->orderBy('id');
        }
        if ($request->filled('position_of')) {
            $request->validate(['position_of' => 'required|integer|min:1']);
            $grammar = $query->getQuery()->getGrammar();
            $key = $grammar->wrap($query->getModel()->qualifyColumn('id'));
            $order = $column.($request->input('direction') === 'desc' ? ' desc' : ' asc').($sort === 'id' ? '' : ', '.$key.' asc');
            $window = 'order by '.$order;
            $ranked = (clone $query)->reorder()->selectRaw("$key as id, row_number() over ($window) as position, count(*) over () as total, lag($key) over ($window) as previous, lead($key) over ($window) as next, first_value($key) over ($window) as first, last_value($key) over ($window rows between unbounded preceding and unbounded following) as last");
            $navigation = DB::query()->fromSub($ranked->toBase(), 'navigation')->where('id', $request->integer('position_of'))->first();
            abort_unless($navigation, 404);

            return response()->json(['navigation' => collect($navigation)->except('id')->map(fn ($value) => $value === null ? null : (int) $value)]);
        }
        $relations = match ($entity) {
            'companies' => ['contacts' => fn ($query) => $query->where('status', true)->where('is_primary', true), 'emails' => fn ($query) => $query->where('status', true)->where('is_primary', true), 'addresses' => fn ($query) => $query->where('status', true)->where('is_primary', true), 'parentCompany:id,name'], 'people' => ['city.country', 'linkedPeople', 'associations.company', 'bankOfficers.bank', 'bankOfficers.branch'], 'branches' => ['city.country'],'officers' => ['person.linkedPeople', 'branch'],'accounts' => ['branch.bank', 'branch.city.country', 'person.linkedPeople', 'secondPerson.linkedPeople', 'thirdPerson.linkedPeople'], 'bank-accounts' => ['branch.bank', 'branch.city.country', 'person.linkedPeople', 'secondPerson.linkedPeople', 'thirdPerson.linkedPeople', 'company', 'companyAddress'],'associations' => ['company'],'classifications' => ['businessType'],'person-markas' => ['marka'],'cheques' => ['country', 'bank', 'branch', 'chequeAccount.branch.bank', 'depositAccount.branch.bank', 'party.linkedPeople', 'khata.businessType', 'khata.association.company'],'godowns' => ['city.country', 'companies'],'ports' => ['country', 'otherCountry', 'city', 'godown'],'trade-parties' => TradeParty::DETAIL_RELATIONS,'cash-accounts' => ['company:id,name', 'city:id,name'],'cash-entries' => CashEntry::DETAIL_RELATIONS,default => []
        };
        $page = $query->with($relations)->paginate(min(100, max(1, $request->integer('per_page', 20))));

        return response()->json(['data' => $page->getCollection()->map(fn ($r) => $this->records->serialize($entity, $r)), 'meta' => ['current_page' => $page->currentPage(), 'last_page' => $page->lastPage(), 'per_page' => $page->perPage(), 'total' => $page->total(), 'from' => $page->firstItem(), 'to' => $page->lastItem()]]);
    }
}
