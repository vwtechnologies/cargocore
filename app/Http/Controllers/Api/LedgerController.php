<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Person;
use App\Models\PersonBankAccount;
use App\Models\PersonClassification;
use App\Models\PersonCompany;
use App\Modules\Access\Access;
use App\Modules\BankStatements\AccountBalance;
use App\Modules\Shared\VisibleRecords;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Query\Builder as QueryBuilder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * Ledgers kept per person and company: the person's business roles in the company, and every bank statement
 * row imported for those roles, oldest first, with a running balance from the roles' opening balances.
 */
class LedgerController extends Controller
{
    /** Ledger rows shown per page. */
    public const PER_PAGE = 100;

    /** The person's active companies, each with the person's business roles there and the ledger totals. */
    public function companies(Request $request, int $person): JsonResponse
    {
        $record = $this->person($request, $person);
        $associations = $this->associations($request, $record->id)->get()
            ->sortBy(fn (PersonCompany $association): string => mb_strtolower((string) $association->company?->name))
            ->values();
        $totals = $this->totalsByRole($record->id, $associations->flatMap(fn (PersonCompany $association) => $association->classifications->modelKeys())->all());

        return response()->json(['data' => [
            'person' => $this->personSummary($record),
            'companies' => $associations->map(fn (PersonCompany $association): array => [
                ...$this->companySummary($association),
                ...$this->summary($association->classifications, $totals),
            ]),
        ]]);
    }

    /**
     * One person's ledger in one company. `role` narrows the ledger to one of the person's business roles there, and
     * `category` to the statements imported under one account category (type of money). Opening balances belong to
     * the business role, not to a category, so a ledger narrowed to a category starts from zero.
     */
    public function show(Request $request, int $person, int $company): JsonResponse
    {
        $record = $this->person($request, $person);
        $association = $this->associations($request, $record->id)->where('company_id', $company)->firstOrFail();
        $roles = $association->classifications;
        $data = $request->validate([
            'role' => ['nullable', 'integer', Rule::in($roles->modelKeys())],
            'category' => ['nullable', 'string', Rule::in(PersonBankAccount::CATEGORIES)],
            'page' => ['nullable', 'integer', 'min:1'],
        ], ['role.in' => 'Select one of the person\'s business roles in this company.', 'category.in' => 'Select a valid account category.']);
        $scope = isset($data['role']) ? $roles->whereIn('id', [(int) $data['role']])->values() : $roles;
        $category = $data['category'] ?? null;
        $totals = $this->totalsByRole($record->id, $roles->modelKeys(), $category);
        $summary = $this->summary($scope, $totals, withOpening: $category === null) + [
            'category' => $category,
            'categories' => $this->categoryTotals($record->id, $scope->modelKeys()),
        ];
        $openingCents = AccountBalance::cents($summary['opening_balance']);
        $entries = DB::query()->fromSub($this->entries($record->id, $scope->modelKeys(), $category), 'entries')
            ->orderBy('transaction_date')->orderBy('period_from')->orderBy('bank_statement_id')->orderBy('line_number')->orderBy('id')
            ->paginate(self::PER_PAGE, ['*'], 'page', (int) ($data['page'] ?? 1));
        $roleNames = $roles->mapWithKeys(fn (PersonClassification $role): array => [$role->id => $role->businessType?->name]);

        return response()->json([
            'data' => [
                'person' => $this->personSummary($record),
                'company' => $this->companySummary($association),
                'summary' => $summary,
                'entries' => collect($entries->items())->map(fn (object $entry): array => [
                    'id' => (int) $entry->id,
                    'transaction_date' => $entry->transaction_date,
                    'value_date' => $entry->value_date,
                    'description' => $entry->description,
                    'reference' => $entry->reference,
                    'debit' => $entry->debit,
                    'credit' => $entry->credit,
                    'balance' => AccountBalance::amount($openingCents + AccountBalance::cents($entry->running)),
                    'business_role_id' => (int) $entry->person_classification_id,
                    'business_role_name' => $roleNames[$entry->person_classification_id] ?? null,
                    'bank_account_id' => (int) $entry->person_bank_account_id,
                    'bank_account_title' => $entry->account_title,
                    'bank_account_number' => $entry->account_number,
                    'category' => $entry->category,
                ]),
            ],
            'meta' => ['current_page' => $entries->currentPage(), 'last_page' => $entries->lastPage(), 'total' => $entries->total(), 'per_page' => $entries->perPage()],
        ]);
    }

    private function person(Request $request, int $person): Person
    {
        foreach (['people', 'associations', 'bank-statements'] as $module) {
            Access::authorize($request->user(), $module, 'view');
        }

        return Access::query('people', $request->user())->with(['linkedPeople', 'employeeProfile.types'])->findOrFail($person);
    }

    /**
     * The person's active company associations, with the company and every business role the person has there.
     * Inactive roles stay listed, so rows already imported for them still count in the ledger.
     *
     * @return Builder<PersonCompany>
     */
    private function associations(Request $request, int $person): Builder
    {
        return VisibleRecords::apply(Access::query('associations', $request->user()), 'associations')
            ->where('person_id', $person)
            ->with(['company:id,code,name,ntn', 'classifications' => fn ($roles) => $roles->with('businessType:id,name')->orderBy('id')]);
    }

    /**
     * Ledger rows of the person's statements imported for the given business roles, each with the running total
     * of credits less debits up to and including the row.
     */
    private function entries(int $person, array $roleIds, ?string $category = null): QueryBuilder
    {
        return $this->lines($person, $roleIds, $category)
            ->join('person_bank_accounts as accounts', 'accounts.id', '=', 'statements.person_bank_account_id')
            ->select([
                'lines.id', 'lines.bank_statement_id', 'lines.line_number', 'lines.transaction_date', 'lines.value_date', 'lines.description',
                'lines.reference', 'lines.debit', 'lines.credit', 'statements.period_from', 'statements.person_classification_id', 'statements.category',
                'statements.person_bank_account_id', 'accounts.account_title', 'accounts.account_number',
            ])
            ->selectRaw('SUM(COALESCE(lines.credit, 0) - COALESCE(lines.debit, 0)) OVER (ORDER BY lines.transaction_date, statements.period_from, lines.bank_statement_id, lines.line_number, lines.id) AS running');
    }

    /**
     * Number of rows and debit / credit totals per business role.
     *
     * @param  list<int>  $roleIds
     * @return Collection<int, object{rows: int, debit: ?string, credit: ?string}>
     */
    private function totalsByRole(int $person, array $roleIds, ?string $category = null): Collection
    {
        if ($roleIds === []) {
            return collect();
        }

        return $this->lines($person, $roleIds, $category)
            ->groupBy('statements.person_classification_id')
            ->select('statements.person_classification_id')
            ->selectRaw('COUNT(*) AS `rows`, SUM(COALESCE(lines.debit, 0)) AS debit, SUM(COALESCE(lines.credit, 0)) AS credit')
            ->get()
            ->keyBy('person_classification_id');
    }

    /**
     * Number of rows and debit / credit totals per account category for the given business roles, in the standard
     * category order; rows of statements imported without a category are listed last under `null`.
     *
     * @param  list<int>  $roleIds
     * @return list<array{key: ?string, entry_count: int, total_debit: string, total_credit: string}>
     */
    private function categoryTotals(int $person, array $roleIds): array
    {
        $order = array_flip(PersonBankAccount::CATEGORIES_IN_ORDER);

        return $this->lines($person, $roleIds)
            ->groupBy('statements.category')
            ->select('statements.category')
            ->selectRaw('COUNT(*) AS `rows`, SUM(COALESCE(lines.debit, 0)) AS debit, SUM(COALESCE(lines.credit, 0)) AS credit')
            ->get()
            ->sortBy(fn (object $row): int => $order[$row->category] ?? PHP_INT_MAX)
            ->map(fn (object $row): array => [
                'key' => $row->category,
                'entry_count' => (int) $row->rows,
                'total_debit' => AccountBalance::amount(AccountBalance::cents($row->debit)),
                'total_credit' => AccountBalance::amount(AccountBalance::cents($row->credit)),
            ])
            ->values()
            ->all();
    }

    /** Statement rows of the person's imported statements for the given business roles, and category when given. */
    private function lines(int $person, array $roleIds, ?string $category = null): QueryBuilder
    {
        return DB::table('bank_statement_lines as lines')
            ->join('bank_statements as statements', 'statements.id', '=', 'lines.bank_statement_id')
            ->where('statements.person_id', $person)
            ->whereNull('statements.deleted_at')
            ->whereIn('statements.person_classification_id', $roleIds === [] ? [0] : $roleIds)
            ->when($category !== null, fn (QueryBuilder $query) => $query->where('statements.category', $category));
    }

    /**
     * The business roles with their opening balances and row totals, and the ledger totals across them. Without
     * `withOpening` the ledger totals leave the opening balances out, for a ledger narrowed to one category.
     *
     * @param  Collection<int, PersonClassification>  $roles
     * @param  Collection<int, object>  $totals
     * @return array{roles: list<array<string, mixed>>, entry_count: int, opening_balance: string, total_debit: string, total_credit: string, closing_balance: string}
     */
    private function summary(Collection $roles, Collection $totals, bool $withOpening = true): array
    {
        $opening = $debit = $credit = $count = 0;
        $listed = [];
        foreach ($roles as $role) {
            $total = $totals[$role->id] ?? null;
            $roleOpening = AccountBalance::cents($role->opening_balance);
            $roleDebit = AccountBalance::cents($total?->debit);
            $roleCredit = AccountBalance::cents($total?->credit);
            $opening += $roleOpening;
            $debit += $roleDebit;
            $credit += $roleCredit;
            $count += (int) ($total?->rows ?? 0);
            $listed[] = [
                'id' => $role->id,
                'business_type_id' => $role->business_type_id,
                'name' => $role->businessType?->name ?? 'Unavailable role',
                'status' => (bool) $role->status,
                'opening_balance' => $role->opening_balance === null ? null : AccountBalance::amount($roleOpening),
                'entry_count' => (int) ($total?->rows ?? 0),
                'closing_balance' => AccountBalance::amount($roleOpening + $roleCredit - $roleDebit),
            ];
        }

        return [
            'roles' => $listed,
            'entry_count' => $count,
            'opening_balance' => AccountBalance::amount($withOpening ? $opening : 0),
            'total_debit' => AccountBalance::amount($debit),
            'total_credit' => AccountBalance::amount($credit),
            'closing_balance' => AccountBalance::amount(($withOpening ? $opening : 0) + $credit - $debit),
        ];
    }

    /**
     * @return array{id: int, name: string, display_name: string, code: ?string, cnic: ?string, employee_types: list<string>}
     */
    private function personSummary(Person $person): array
    {
        return [
            'id' => $person->id,
            'name' => $person->name,
            'display_name' => $person->displayName(),
            'code' => $person->code,
            'cnic' => $person->cnic,
            'employee_types' => $person->employeeProfile?->types->sortBy('name')->pluck('name')->values()->all() ?? [],
        ];
    }

    /**
     * @return array{id: int, association_id: int, code: ?string, name: ?string, ntn: ?string}
     */
    private function companySummary(PersonCompany $association): array
    {
        return [
            'id' => $association->company_id,
            'association_id' => $association->id,
            'code' => $association->company?->code,
            'name' => $association->company?->name,
            'ntn' => $association->company?->ntn,
        ];
    }
}
