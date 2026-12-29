<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\CashAccount;
use App\Models\Person;
use App\Modules\Access\Access;
use App\Modules\BankStatements\AccountBalance;
use App\Modules\BankStatements\CompanyBankBalances;
use App\Modules\Cash\CashBalances;
use App\Modules\Cash\CashBook;
use App\Modules\Shared\VisibleRecords;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Validation\Rule;

/**
 * Cash in Hand: what each cash account has in the office and with people as amanat, the totals per company beside its
 * bank balance, and the book of one account. Cash accounts and entries themselves are saved through the generic forms.
 */
class CashController extends Controller
{
    /** Balances of every active cash account, and per company and currency. Currencies are never added together. */
    public function summary(Request $request): JsonResponse
    {
        $this->authorizeBalances($request);
        $user = $request->user();
        $accounts = VisibleRecords::apply(Access::query('cash-accounts', $user), 'cash-accounts')
            ->with(['company:id,name', 'city:id,name'])
            ->orderBy('display_sequence')->orderBy('id')
            ->get();
        $balances = CashBalances::forAccounts($accounts);
        $people = Person::withTrashed()->with('linkedPeople')
            ->findMany(array_unique(array_merge([], ...array_map(fn (array $balance): array => array_keys($balance['holders']), array_values($balances)))))
            ->keyBy('id');

        return response()->json(['data' => [
            'accounts' => $accounts->map(fn (CashAccount $account): array => [
                'id' => $account->id,
                'code' => $account->code,
                'name' => $account->name,
                'company_id' => $account->company_id,
                'company_name' => $account->company?->name,
                'city_name' => $account->city?->name,
                'currency' => $account->currency,
                'office' => AccountBalance::amount($balances[$account->id]['office']),
                'amanat' => AccountBalance::amount($balances[$account->id]['amanat']),
                'total' => AccountBalance::amount($balances[$account->id]['total']),
                'holders' => collect($balances[$account->id]['holders'])
                    ->map(fn (int $cents, int $person): array => ['person_id' => $person, 'person_name' => $people[$person]?->displayName(), 'amount' => AccountBalance::amount($cents)])
                    ->sortBy(fn (array $holder): string => mb_strtolower((string) $holder['person_name']))->values(),
            ])->values(),
            ...$this->companyTotals($request, $accounts, $balances),
        ]]);
    }

    /** One cash account's book, for a period or for one person's amanat, with the balance after every row. */
    public function book(Request $request, int $account): JsonResponse
    {
        $this->authorizeBalances($request);
        $record = Access::query('cash-accounts', $request->user())->with(['company:id,name', 'city:id,name'])->findOrFail($account);
        $filters = $request->validate([
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
            'person_id' => ['nullable', 'integer', 'min:1'],
            'page' => ['nullable', 'integer', 'min:1'],
            'order' => ['nullable', 'string', Rule::in(['asc', 'desc'])],
        ], ['to.after_or_equal' => 'The end date must be on or after the start date.']);
        ['summary' => $summary, 'entries' => $entries, 'page' => $page] = (new CashBook($record, $request->user()))->read($filters);

        return response()->json([
            'data' => [
                'account' => [
                    'id' => $record->id, 'code' => $record->code, 'name' => $record->name, 'company_name' => $record->company?->name,
                    'city_name' => $record->city?->name, 'currency' => $record->currency, 'status' => (bool) $record->status,
                ],
                'person_name' => isset($filters['person_id']) ? Person::withTrashed()->with('linkedPeople')->findOrFail($filters['person_id'])->displayName() : null,
                'summary' => $summary,
                'entries' => $entries,
            ],
            'meta' => ['current_page' => $page->currentPage(), 'last_page' => $page->lastPage(), 'total' => $page->total(), 'per_page' => $page->perPage()],
        ]);
    }

    private function authorizeBalances(Request $request): void
    {
        Access::authorize($request->user(), 'cash-accounts', 'view');
        abort_unless(CashBook::showsBalances($request->user()), 403, 'Cash balances are hidden for you.');
    }

    /**
     * Each company's cash beside its bank balance, one row per currency. Companies with neither are left out.
     *
     * @param  Collection<int, CashAccount>  $accounts
     * @param  array<int, array{opening: int, office: int, amanat: int, total: int, holders: array<int, int>}>  $balances
     * @return array{companies: list<array<string, mixed>>, bank_balances_shown: bool}
     */
    private function companyTotals(Request $request, Collection $accounts, array $balances): array
    {
        $companies = VisibleRecords::apply(Access::query('companies', $request->user()), 'companies')
            ->orderByRaw('display_sequence IS NULL')->orderBy('display_sequence')->orderBy('name')
            ->get(['id', 'name']);
        $bank = CompanyBankBalances::byCurrency($request->user(), $companies->modelKeys());
        $rows = [];
        foreach ($companies as $company) {
            $own = $accounts->where('company_id', $company->id);
            $currencies = $own->pluck('currency')->merge(array_keys($bank[$company->id] ?? []))->unique()
                ->sortBy(fn (string $currency): string => $currency === 'PKR' ? '' : $currency);
            foreach ($currencies as $currency) {
                $cash = $own->where('currency', $currency);
                $sum = fn (string $key): string => AccountBalance::amount($cash->sum(fn (CashAccount $account): int => $balances[$account->id][$key]));
                $rows[] = [
                    'company_id' => $company->id,
                    'company_name' => $company->name,
                    'currency' => $currency,
                    'cash_accounts' => $cash->count(),
                    'office' => $sum('office'),
                    'amanat' => $sum('amanat'),
                    'cash' => $sum('total'),
                    'bank' => $bank === null ? null : AccountBalance::amount($bank[$company->id][$currency]['cents'] ?? 0),
                    'bank_accounts' => $bank === null ? null : ($bank[$company->id][$currency]['accounts'] ?? 0),
                ];
            }
        }

        return ['companies' => $rows, 'bank_balances_shown' => $bank !== null];
    }
}
