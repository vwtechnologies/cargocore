<?php

namespace App\Http\Controllers\Api;

use App\Models\CashAccount;
use App\Models\Company;
use App\Models\LedgerEntry;
use App\Models\PersonClassification;
use App\Modules\Access\Access;
use App\Modules\BankStatements\AccountBalance;
use App\Modules\BankStatements\CompanyBankBalances;
use App\Modules\Cash\CashBalances;
use App\Modules\Cash\CashBook;
use App\Modules\Shared\VisibleRecords;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * Ledgers seen company by company, across every party's account (khata) there. A group company's totals roll up
 * into its parent company, so the main company shows the whole group. A linked company keeps separate books: it is
 * listed under its parent with its own totals, but they are not added to the parent's; its money reaches the parent
 * only through an entry in the parent's own ledger, such as a cheque the linked company pays it.
 */
class CompanyLedgerController extends LedgerController
{
    /**
     * Every company the user can see, in tree order with its depth, each with its own ledger totals, bank balance
     * and Cash in Hand (both PKR, as ledgers are), the consolidated totals of it and its group companies, and the grand total of the main companies.
     */
    public function overview(Request $request): JsonResponse
    {
        $this->authorizeLedgers($request);
        $companies = $this->visibleCompanies($request);
        $roles = $this->visibleRoles($request);
        $opening = PersonClassification::query()->whereIn('person_classifications.id', $roles)
            ->join('person_companies', 'person_companies.id', '=', 'person_classifications.person_company_id')
            ->groupBy('person_companies.company_id')
            ->selectRaw('person_companies.company_id, SUM(person_classifications.opening_balance) AS opening')
            ->pluck('opening', 'company_id');
        $totals = LedgerEntry::query()->whereIn('person_classification_id', $roles)
            ->groupBy('company_id')
            ->selectRaw('company_id, '.self::TOTALS)
            ->get()->keyBy('company_id');
        $bank = CompanyBankBalances::byCurrency($request->user(), $companies->modelKeys());
        $cash = $this->cashBalances($request, $companies->modelKeys());

        $own = [];
        foreach ($companies as $company) {
            $own[$company->id] = [
                'opening' => AccountBalance::cents($opening[$company->id] ?? null),
                'received' => AccountBalance::cents($totals[$company->id]->credit ?? null),
                'paid' => AccountBalance::cents($totals[$company->id]->debit ?? null),
                'entries' => (int) ($totals[$company->id]->rows ?? 0),
                'bank' => $bank[$company->id]['PKR']['cents'] ?? 0,
                'accounts' => $bank[$company->id]['PKR']['accounts'] ?? 0,
                'cash' => $cash[$company->id]['cents'] ?? 0,
                'cash_accounts' => $cash[$company->id]['accounts'] ?? 0,
            ];
        }
        $children = $this->childrenByParent($companies);
        $rows = [];
        $grand = $this->zero();
        foreach ($children[0] ?? [] as $root) {
            $grand = $this->add($grand, $this->walk($root, 0, true, $children, $own, $rows, []));
        }

        return response()->json(['data' => [
            'companies' => $rows,
            'total' => $this->figures($grand),
            'bank_balances_shown' => $bank !== null,
            'cash_balances_shown' => $cash !== null,
        ]]);
    }

    /**
     * The entries of one company's ledger, every party's account together, with a running balance. `include_group`
     * adds the entries of its group companies, all the way down; linked companies are never included. `type`,
     * `mode` and `from`/`to` narrow the rows as on a person's ledger.
     */
    public function ledger(Request $request, int $company): JsonResponse
    {
        $this->authorizeLedgers($request);
        $companies = $this->visibleCompanies($request);
        $record = $companies->firstWhere('id', $company) ?? abort(404);
        $data = $request->validate([
            'include_group' => ['nullable', 'boolean'],
            'page' => ['nullable', 'integer', 'min:1'],
            'type' => ['nullable', 'string', Rule::in(array_keys(LedgerEntry::LEDGER_TYPES))],
            'mode' => ['nullable', 'string', Rule::in(array_keys(LedgerEntry::PAYMENT_MODES))],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
            'order' => ['nullable', 'string', Rule::in(['asc', 'desc'])],
        ], ['to.after_or_equal' => 'The end date must be on or after the start date.']);
        $includeGroup = (bool) ($data['include_group'] ?? false);
        $companyIds = $includeGroup ? $this->groupIds($record->id, $this->childrenByParent($companies)) : [$record->id];
        $roles = $this->visibleRoles($request);
        $scope = fn (): Builder => LedgerEntry::query()->whereIn('company_id', $companyIds)->whereIn('person_classification_id', $roles);
        $rolesOpening = AccountBalance::cents(PersonClassification::query()->whereIn('person_classifications.id', $roles)
            ->whereHas('association', fn (Builder $association) => $association->whereIn('company_id', $companyIds))
            ->sum('opening_balance'));
        $net = fn (?string $before = null, ?string $through = null): int => AccountBalance::cents($scope()
            ->when($before, fn (Builder $query) => $query->where('entry_date', '<', $before))
            ->when($through, fn (Builder $query) => $query->where('entry_date', '<=', $through))
            ->sum(DB::raw(self::NET)));
        $totals = $this->filtered($scope(), $data)->toBase()->selectRaw(self::TOTALS)->first();
        $ledger = $scope()->select('ledger_entries.*')->selectRaw('SUM('.self::NET.') OVER (ORDER BY entry_date, id) AS running');
        $order = $data['order'] ?? 'asc';
        $page = $this->filtered(LedgerEntry::query()->fromSub($ledger, 'ledger_entries')->select('ledger_entries.*')
            ->with([...self::ENTRY_RELATIONS, 'company:id,name']), $data)
            ->orderBy('entry_date', $order)->orderBy('id', $order)
            ->paginate(self::PER_PAGE, ['*'], 'page', (int) ($data['page'] ?? 1));

        return response()->json([
            'data' => [
                'company' => ['id' => $record->id, 'code' => $record->code, 'name' => $record->name, 'parent_link' => $record->parent_link],
                'include_group' => $includeGroup,
                'companies_included' => $companies->whereIn('id', $companyIds)->pluck('name')->values(),
                'summary' => [
                    'entry_count' => (int) $totals->rows,
                    'opening_balance' => AccountBalance::amount($rolesOpening + (isset($data['from']) ? $net($data['from']) : 0)),
                    'total_debit' => AccountBalance::amount(AccountBalance::cents($totals->debit)),
                    'total_credit' => AccountBalance::amount(AccountBalance::cents($totals->credit)),
                    'closing_balance' => AccountBalance::amount($rolesOpening + $net(null, $data['to'] ?? null)),
                    'filtered' => collect(['type', 'mode', 'from', 'to'])->contains(fn (string $key): bool => isset($data[$key])),
                ],
                'entries' => $page->getCollection()->map(fn (LedgerEntry $entry): array => [
                    ...$this->entrySummary($entry),
                    'company_name' => $entry->company?->name,
                    'khata_name' => ($entry->entry_type === 'debit' ? $entry->sender : $entry->receiver)?->name,
                    'balance' => AccountBalance::amount($rolesOpening + AccountBalance::cents($entry->running)),
                ])->values(),
            ],
            'meta' => ['current_page' => $page->currentPage(), 'last_page' => $page->lastPage(), 'total' => $page->total(), 'per_page' => self::PER_PAGE],
        ]);
    }

    private function authorizeLedgers(Request $request): void
    {
        foreach (['companies', 'ledgers'] as $module) {
            Access::authorize($request->user(), $module, 'view');
        }
    }

    /**
     * The active companies the user can see, in display order.
     *
     * @return Collection<int, Company>
     */
    private function visibleCompanies(Request $request): Collection
    {
        return VisibleRecords::apply(Access::query('companies', $request->user()), 'companies')
            ->orderByRaw('display_sequence IS NULL')->orderBy('display_sequence')->orderBy('name')
            ->get(['id', 'code', 'short_name', 'name', 'parent_company_id', 'parent_link', 'display_sequence']);
    }

    /**
     * The business roles whose ledgers the user may see: those of the person–company links still available,
     * inactive roles included, as on a person's ledger.
     *
     * @return Builder<PersonClassification>
     */
    private function visibleRoles(Request $request): Builder
    {
        return PersonClassification::query()
            ->whereHas('association', fn (Builder $association) => VisibleRecords::apply($association, 'associations'))
            ->select('person_classifications.id');
    }

    /**
     * The PKR Cash in Hand of each company's active cash accounts, or null when the user may not see it.
     *
     * @param  list<int>  $companyIds
     * @return array<int, array{cents: int, accounts: int}>|null
     */
    private function cashBalances(Request $request, array $companyIds): ?array
    {
        if (! CashBook::showsBalances($request->user())) {
            return null;
        }
        $accounts = VisibleRecords::apply(Access::query('cash-accounts', $request->user()), 'cash-accounts')
            ->whereIn('company_id', $companyIds ?: [0])->where('currency', 'PKR')
            ->get();
        $balances = CashBalances::forAccounts($accounts);

        return $accounts->groupBy('company_id')->map(fn (Collection $group): array => [
            'cents' => $group->sum(fn (CashAccount $account): int => $balances[$account->id]['total']),
            'accounts' => $group->count(),
        ])->all();
    }

    /**
     * Companies grouped under their parent id; a company whose parent the user cannot see is listed at the top (0).
     *
     * @param  Collection<int, Company>  $companies
     * @return array<int, list<Company>>
     */
    private function childrenByParent(Collection $companies): array
    {
        $visible = array_flip($companies->modelKeys());
        $children = [];
        foreach ($companies as $company) {
            $parent = (int) $company->parent_company_id;
            $children[isset($visible[$parent]) ? $parent : 0][] = $company;
        }

        return $children;
    }

    /**
     * The company and its group companies, all the way down. Linked companies, and everything under them, are left out.
     *
     * @param  array<int, list<Company>>  $children
     * @return list<int>
     */
    private function groupIds(int $companyId, array $children): array
    {
        $ids = [$companyId];
        for ($index = 0; $index < count($ids); $index++) {
            foreach ($children[$ids[$index]] ?? [] as $child) {
                if ($child->parent_link !== Company::LINKED && ! in_array($child->id, $ids, true)) {
                    $ids[] = $child->id;
                }
            }
        }

        return $ids;
    }

    /**
     * Adds the company and the companies under it to the rows, and returns its consolidated totals: its own plus
     * those of its group companies.
     *
     * @param  array<int, list<Company>>  $children
     * @param  array<int, array{opening: int, received: int, paid: int, entries: int, bank: int, accounts: int, cash: int, cash_accounts: int}>  $own
     * @param  list<array<string, mixed>>  $rows
     * @param  list<int>  $path
     * @return array{opening: int, received: int, paid: int, entries: int, bank: int, accounts: int, cash: int, cash_accounts: int}
     */
    private function walk(Company $company, int $depth, bool $included, array $children, array $own, array &$rows, array $path): array
    {
        $index = count($rows);
        $rows[] = [];
        $consolidated = $own[$company->id];
        $path[] = $company->id;
        foreach ($children[$company->id] ?? [] as $child) {
            if (in_array($child->id, $path, true)) {
                continue;
            }
            $childIncluded = $child->parent_link !== Company::LINKED;
            $childTotals = $this->walk($child, $depth + 1, $childIncluded, $children, $own, $rows, $path);
            if ($childIncluded) {
                $consolidated = $this->add($consolidated, $childTotals);
            }
        }
        $rows[$index] = [
            'id' => $company->id,
            'code' => $company->short_name ?: $company->code,
            'name' => $company->name,
            'parent_company_id' => $company->parent_company_id,
            'parent_link' => $company->parent_link,
            'depth' => $depth,
            'included_in_parent' => $depth > 0 && $included,
            'has_group_companies' => collect($children[$company->id] ?? [])->contains(fn (Company $child): bool => $child->parent_link !== Company::LINKED),
            'own' => $this->figures($own[$company->id]),
            'consolidated' => $this->figures($consolidated),
        ];

        return $consolidated;
    }

    /** @return array{opening: int, received: int, paid: int, entries: int, bank: int, accounts: int, cash: int, cash_accounts: int} */
    private function zero(): array
    {
        return ['opening' => 0, 'received' => 0, 'paid' => 0, 'entries' => 0, 'bank' => 0, 'accounts' => 0, 'cash' => 0, 'cash_accounts' => 0];
    }

    /**
     * @param  array{opening: int, received: int, paid: int, entries: int, bank: int, accounts: int, cash: int, cash_accounts: int}  $a
     * @param  array{opening: int, received: int, paid: int, entries: int, bank: int, accounts: int, cash: int, cash_accounts: int}  $b
     * @return array{opening: int, received: int, paid: int, entries: int, bank: int, accounts: int, cash: int, cash_accounts: int}
     */
    private function add(array $a, array $b): array
    {
        return array_map(fn (string $key): int => $a[$key] + $b[$key], array_combine(array_keys($a), array_keys($a)));
    }

    /**
     * Totals as amounts; the balance is the opening balances plus money received less money paid.
     *
     * @param  array{opening: int, received: int, paid: int, entries: int, bank: int, accounts: int, cash: int, cash_accounts: int}  $totals
     * @return array{opening_balance: string, total_received: string, total_paid: string, balance: string, entry_count: int, bank_balance: string, bank_accounts: int, cash_balance: string, cash_accounts: int}
     */
    private function figures(array $totals): array
    {
        return [
            'opening_balance' => AccountBalance::amount($totals['opening']),
            'total_received' => AccountBalance::amount($totals['received']),
            'total_paid' => AccountBalance::amount($totals['paid']),
            'balance' => AccountBalance::amount($totals['opening'] + $totals['received'] - $totals['paid']),
            'entry_count' => $totals['entries'],
            'bank_balance' => AccountBalance::amount($totals['bank']),
            'bank_accounts' => $totals['accounts'],
            'cash_balance' => AccountBalance::amount($totals['cash']),
            'cash_accounts' => $totals['cash_accounts'],
        ];
    }
}
