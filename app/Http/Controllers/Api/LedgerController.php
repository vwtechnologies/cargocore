<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\LedgerEntry;
use App\Models\Person;
use App\Models\PersonBankAccount;
use App\Models\PersonClassification;
use App\Models\PersonCompany;
use App\Modules\Access\Access;
use App\Modules\BankStatements\AccountBalance;
use App\Modules\Shared\DomainRules;
use App\Modules\Shared\VisibleRecords;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * Ledgers kept per person and company: the person's business roles in the company, their opening balances, and
 * the entries saved on the payment entry form (see LedgerVoucherController). Each entry is money the person sent or
 * received: a credit on the ledger when the person received it, a debit when the person sent it. Bank statement rows
 * reach a ledger only once someone assigns them to a party's account (khata) on that form.
 */
class LedgerController extends Controller
{
    /** Ledger rows shown per page. */
    public const PER_PAGE = 100;

    /** Relations shown on each ledger row. */
    protected const ENTRY_RELATIONS = [
        'sender:id,name', 'receiver:id,name', 'creator:id,name', 'businessRole.businessType:id,name',
        'bankAccount:id,person_id,account_title,account_number,bank_branch_id', 'bankAccount.branch:id,bank_id', 'bankAccount.branch.bank:id,name',
        'cashAccount:id,name', 'partyBankAccount:id,account_title,account_number,bank_branch_id', 'partyBankAccount.branch:id,bank_id', 'partyBankAccount.branch.bank:id,name',
    ];

    /**
     * Ledgers are shown from the company's point of view: money received from the party (stored as the party's
     * debit) is a credit and adds to the balance; money paid to the party (stored as the party's credit) is a debit
     * and takes from it.
     */
    protected const RECEIVED = "entry_type = 'debit'";

    protected const PAID = "entry_type = 'credit'";

    /** The signed amount of an entry: money received adds to the balance, money paid takes from it. */
    protected const NET = 'CASE WHEN '.self::PAID.' THEN -amount ELSE amount END';

    /** The SQL totals of the rows: their count, the money paid (debit) and the money received (credit). */
    protected const TOTALS = 'COUNT(*) AS `rows`, SUM(CASE WHEN '.self::PAID.' THEN amount ELSE 0 END) AS debit, SUM(CASE WHEN '.self::RECEIVED.' THEN amount ELSE 0 END) AS credit';

    /** Columns the ledger can be sorted by, as SQL over the ledger rows. */
    protected const SORTS = [
        'date' => 'entry_date',
        'type' => 'CASE WHEN '.self::PAID." THEN 'debit' ELSE 'credit' END",
        'mode' => 'payment_mode',
        'debit' => 'CASE WHEN '.self::PAID.' THEN amount ELSE 0 END',
        'credit' => 'CASE WHEN '.self::RECEIVED.' THEN amount ELSE 0 END',
        'balance' => 'running',
        'party' => "(SELECT people.name FROM people WHERE people.id = CASE WHEN ledger_entries.entry_type = 'debit' THEN ledger_entries.receiver_person_id ELSE ledger_entries.sender_person_id END)",
        'account' => '(SELECT person_bank_accounts.account_title FROM person_bank_accounts WHERE person_bank_accounts.id = ledger_entries.person_bank_account_id)',
        'role' => '(SELECT business_types.name FROM person_classifications JOIN business_types ON business_types.id = person_classifications.business_type_id WHERE person_classifications.id = ledger_entries.person_classification_id)',
    ];

    /** The person's active companies, each with the person's business roles there and the ledger totals. */
    public function companies(Request $request, int $person): JsonResponse
    {
        $record = $this->person($request, $person);
        $associations = $this->associations($request, $record->id)->get()
            ->sortBy(fn (PersonCompany $association): string => mb_strtolower((string) $association->company?->name))
            ->values();

        return response()->json(['data' => [
            'person' => $this->personSummary($record),
            'companies' => $associations->map(fn (PersonCompany $association): array => [
                ...$this->companySummary($association),
                ...$this->summary($association->classifications),
            ]),
        ]]);
    }

    /**
     * One person's ledger in one company. `role` narrows the ledger to one of the person's business roles there;
     * `type` (credit or debit), `mode` (payment mode) and `from`/`to` (entry dates) narrow the rows shown, and
     * `sort`/`order` order them. Each row keeps its balance from the whole ledger. The opening balance is the
     * balance before `from`, the closing balance the balance at the end of `to`, and the debit and credit totals
     * count only the rows shown.
     */
    public function show(Request $request, int $person, int $company): JsonResponse
    {
        $record = $this->person($request, $person);
        $association = $this->associations($request, $record->id)->where('company_id', $company)->firstOrFail();
        $roles = $association->classifications;
        $data = $request->validate([
            'role' => ['nullable', 'integer', Rule::in($roles->modelKeys())],
            'page' => ['nullable', 'integer', 'min:1'],
            'type' => ['nullable', 'string', Rule::in(array_keys(LedgerEntry::LEDGER_TYPES))],
            'mode' => ['nullable', 'string', Rule::in(array_keys(LedgerEntry::PAYMENT_MODES))],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
            'sort' => ['nullable', 'string', Rule::in(array_keys(self::SORTS))],
            'order' => ['nullable', 'string', Rule::in(['asc', 'desc'])],
        ], [
            'role.in' => 'Select one of the person\'s business roles in this company.',
            'to.after_or_equal' => 'The end date must be on or after the start date.',
        ]);
        $scope = isset($data['role']) ? $roles->whereIn('id', [(int) $data['role']])->values() : $roles;
        $roleIds = $scope->modelKeys() ?: [0];
        $summary = $this->summary($scope);
        $rolesOpeningCents = AccountBalance::cents($summary['opening_balance']);
        $net = fn (?string $before = null, ?string $through = null): int => AccountBalance::cents(LedgerEntry::query()
            ->whereIn('person_classification_id', $roleIds)
            ->when($before, fn (Builder $query) => $query->where('entry_date', '<', $before))
            ->when($through, fn (Builder $query) => $query->where('entry_date', '<=', $through))
            ->sum(DB::raw(self::NET)));
        $openingCents = $rolesOpeningCents + (isset($data['from']) ? $net($data['from']) : 0);
        $closingCents = $rolesOpeningCents + $net(null, $data['to'] ?? null);
        $totals = $this->filtered(LedgerEntry::query()->whereIn('person_classification_id', $roleIds), $data)->toBase()
            ->selectRaw(self::TOTALS)
            ->first();
        $order = $data['order'] ?? 'asc';
        $page = $this->filtered($this->entries($roleIds), $data)
            ->when(($data['sort'] ?? 'date') !== 'date', fn (Builder $query) => $query->orderByRaw(self::SORTS[$data['sort']].' '.$order))
            ->orderBy('entry_date', $order)->orderBy('id', $order)
            ->paginate(self::PER_PAGE, ['*'], 'page', (int) ($data['page'] ?? 1));

        return response()->json([
            'data' => [
                'person' => $this->personSummary($record),
                'company' => $this->companySummary($association),
                'summary' => [
                    ...$summary,
                    'entry_count' => (int) $totals->rows,
                    'opening_balance' => AccountBalance::amount($openingCents),
                    'total_debit' => AccountBalance::amount(AccountBalance::cents($totals->debit)),
                    'total_credit' => AccountBalance::amount(AccountBalance::cents($totals->credit)),
                    'closing_balance' => AccountBalance::amount($closingCents),
                    'filtered' => collect(['type', 'mode', 'from', 'to'])->contains(fn (string $key): bool => isset($data[$key])),
                ],
                'entries' => $page->getCollection()->map(fn (LedgerEntry $entry): array => [
                    ...$this->entrySummary($entry),
                    'balance' => AccountBalance::amount($rolesOpeningCents + AccountBalance::cents($entry->running)),
                ])->values(),
            ],
            'meta' => ['current_page' => $page->currentPage(), 'last_page' => $page->lastPage(), 'total' => $page->total(), 'per_page' => self::PER_PAGE],
        ]);
    }

    /**
     * Narrows ledger rows to one entry type, one payment mode and a range of entry dates, as asked.
     *
     * @param  Builder<LedgerEntry>  $query
     * @param  array<string, mixed>  $filters
     * @return Builder<LedgerEntry>
     */
    protected function filtered(Builder $query, array $filters): Builder
    {
        return $query
            ->when($filters['type'] ?? null, fn (Builder $rows, string $type) => $rows->where('entry_type', LedgerEntry::storedType($type)))
            ->when($filters['mode'] ?? null, fn (Builder $rows, string $mode) => $rows->where('payment_mode', $mode))
            ->when($filters['from'] ?? null, fn (Builder $rows, string $from) => $rows->where('entry_date', '>=', $from))
            ->when($filters['to'] ?? null, fn (Builder $rows, string $to) => $rows->where('entry_date', '<=', $to));
    }

    /**
     * What the entry form offers once the person whose ledger it is has been chosen: the person's active bank
     * accounts, and the person's active companies, each with the person's active business roles there.
     */
    public function entryOptions(Request $request, int $person): JsonResponse
    {
        abort_unless($request->user()->permits('ledgers.create') || $request->user()->permits('ledgers.update'), 403, 'You do not have permission for this action.');
        $receiver = $this->activePerson($request, $person, $request->query('type') === 'debit' ? 'sender_person_id' : 'receiver_person_id');
        $accounts = VisibleRecords::apply(Access::query('bank-accounts', $request->user()), 'bank-accounts')
            ->where('person_id', $receiver->id)->with('branch.bank:id,name,short_name')->orderBy('account_title')->orderBy('id')->get();
        $associations = VisibleRecords::apply(Access::query('associations', $request->user()), 'associations')
            ->where('person_id', $receiver->id)
            ->with(['company:id,code,name', 'classifications' => fn ($roles) => VisibleRecords::apply($roles->getQuery(), 'classifications')->with('businessType:id,name')->orderBy('id')])
            ->get()
            ->sortBy(fn (PersonCompany $association): string => mb_strtolower((string) $association->company?->name))
            ->values();

        return response()->json(['data' => [
            'entry_types' => collect(LedgerEntry::ENTRY_TYPES)->map(fn (string $label, string $key): array => ['key' => $key, 'label' => $label])->values(),
            'payment_modes' => collect(LedgerEntry::PAYMENT_MODES)->map(fn (string $label, string $key): array => ['key' => $key, 'label' => $label])->values(),
            'bank_accounts' => $accounts->map(fn (PersonBankAccount $account): array => [
                'id' => $account->id,
                'account_title' => $account->account_title,
                'account_number' => $account->account_number,
                'bank_name' => $account->branch?->bank?->name,
                'bank_short_name' => $account->branch?->bank?->short_name,
                'branch_name' => $account->branch?->name,
            ])->values(),
            'companies' => $associations->map(fn (PersonCompany $association): array => [
                'id' => $association->company_id,
                'code' => $association->company?->code,
                'name' => $association->company?->name,
                'roles' => $association->classifications->map(fn (PersonClassification $role): array => [
                    'id' => $role->id,
                    'business_type_id' => $role->business_type_id,
                    'name' => $role->businessType?->name ?? 'Unavailable role',
                ])->values(),
            ])->values(),
        ]]);
    }

    /** A person the form may use: one the user can see, and still active. */
    private function activePerson(Request $request, int $person, string $field): Person
    {
        Access::authorize($request->user(), 'people', 'view');

        return VisibleRecords::apply(Access::query('people', $request->user()), 'people')->find($person)
            ?? DomainRules::fail($field, 'Select an active person.');
    }

    /**
     * The entries posted to the given business roles, each with the running total of money received less money paid up to and
     * including it, worked out over the whole ledger in date order so narrowing the rows keeps each balance.
     *
     * @param  list<int>  $roleIds
     * @return Builder<LedgerEntry>
     */
    private function entries(array $roleIds): Builder
    {
        $ledger = LedgerEntry::query()
            ->whereIn('person_classification_id', $roleIds)
            ->select('ledger_entries.*')
            ->selectRaw('SUM('.self::NET.') OVER (ORDER BY entry_date, id) AS running');

        return LedgerEntry::query()->fromSub($ledger, 'ledger_entries')->select('ledger_entries.*')->with(self::ENTRY_RELATIONS);
    }

    /**
     * @return array{id: int, transaction_date: string, value_date: null, entry_type: string, entry_type_label: string, description: string, particulars: string, reference: null, debit: ?string, credit: ?string, party_name: ?string, sender_name: ?string, receiver_name: ?string, amount: string, payment_mode: string, payment_mode_label: string, bank_account_title: ?string, bank_name: ?string, cash_account_name: ?string, party_bank_account_title: ?string, party_bank_name: ?string, notes: ?string, bank_comment: ?string, voucher_id: ?int, on_statement: bool, business_role_name: ?string, entered_by: ?string, entered_at: ?string}
     */
    protected function entrySummary(LedgerEntry $entry): array
    {
        $received = $entry->entry_type === 'debit';
        $party = $received ? $entry->receiver : $entry->sender;
        $mode = LedgerEntry::PAYMENT_MODES[$entry->payment_mode] ?? $entry->payment_mode;
        $amount = AccountBalance::amount(AccountBalance::cents($entry->amount));
        $label = fn (?PersonBankAccount $account): ?string => $account
            ? trim($account->account_title.($account->account_number ? ' · '.$account->account_number : ''))
            : null;
        $account = $label($entry->bankAccount);
        $partyAccount = $label($entry->partyBankAccount);
        $counterpart = $party?->name ?? ($account === null ? null : 'unavailable person');
        $transfer = $entry->isTransfer();
        $particulars = ($received ? 'Received' : 'Paid').match (true) {
            $transfer => ($received ? ' into ' : ' out of ').($entry->bankAccount?->account_title ?: 'Untitled account'),
            $counterpart !== null => ' by '.$counterpart,
            $entry->payment_mode === 'cash' => ' in cash',
            default => '',
        };

        return [
            'id' => $entry->id,
            'transaction_date' => $entry->entry_date->format('Y-m-d'),
            'value_date' => null,
            'entry_type' => $received ? 'credit' : 'debit',
            'entry_type_label' => LedgerEntry::LEDGER_TYPES[$received ? 'credit' : 'debit'],
            'description' => implode(' · ', array_filter([$particulars, $transfer ? 'Own account transfer' : $mode, $account, $entry->cashAccount?->name, $entry->notes])),
            'particulars' => $particulars,
            'reference' => null,
            'debit' => $received ? null : $amount,
            'credit' => $received ? $amount : null,
            'party_name' => $party?->name,
            'sender_name' => $entry->sender?->name,
            'receiver_name' => $entry->receiver?->name,
            'amount' => $amount,
            'payment_mode' => $entry->payment_mode,
            'payment_mode_label' => $mode,
            'bank_account_title' => $account,
            'bank_name' => $entry->bankAccount?->branch?->bank?->name,
            'cash_account_name' => $entry->cashAccount?->name,
            'party_bank_account_title' => $partyAccount,
            'party_bank_name' => $entry->partyBankAccount?->branch?->bank?->name,
            'notes' => $entry->notes,
            'bank_comment' => $entry->bank_comment,
            'voucher_id' => $entry->ledger_voucher_id,
            'on_statement' => $entry->bank_statement_line_id !== null || $entry->party_statement_line_id !== null,
            'business_role_name' => $entry->businessRole?->businessType?->name,
            'entered_by' => $entry->creator?->name,
            'entered_at' => $entry->created_at?->toIso8601String(),
        ];
    }

    private function person(Request $request, int $person): Person
    {
        foreach (['people', 'ledgers'] as $module) {
            Access::authorize($request->user(), $module, 'view');
        }

        return Access::query('people', $request->user())->with(['linkedPeople', 'employeeProfile.types'])->findOrFail($person);
    }

    /**
     * The person's active company associations, with the company and every business role the person has there.
     * Inactive roles stay listed with their opening balances.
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
     * The business roles with their opening balances and entry totals, and the ledger totals across them. Each
     * closing balance is the role's opening balance plus the money received from the party less the money paid.
     *
     * @param  Collection<int, PersonClassification>  $roles
     * @return array{roles: list<array<string, mixed>>, entry_count: int, opening_balance: string, total_debit: string, total_credit: string, closing_balance: string}
     */
    private function summary(Collection $roles): array
    {
        $totals = LedgerEntry::query()->whereIn('person_classification_id', $roles->modelKeys() ?: [0])
            ->groupBy('person_classification_id')
            ->selectRaw('person_classification_id, '.self::TOTALS)
            ->get()->keyBy('person_classification_id');
        $opening = $debit = $credit = $count = 0;
        $listed = [];
        foreach ($roles as $role) {
            $roleOpening = AccountBalance::cents($role->opening_balance);
            $roleDebit = AccountBalance::cents($totals[$role->id]->debit ?? null);
            $roleCredit = AccountBalance::cents($totals[$role->id]->credit ?? null);
            $roleCount = (int) ($totals[$role->id]->rows ?? 0);
            $opening += $roleOpening;
            $debit += $roleDebit;
            $credit += $roleCredit;
            $count += $roleCount;
            $listed[] = [
                'id' => $role->id,
                'business_type_id' => $role->business_type_id,
                'name' => $role->businessType?->name ?? 'Unavailable role',
                'status' => (bool) $role->status,
                'opening_balance' => $role->opening_balance === null ? null : AccountBalance::amount($roleOpening),
                'entry_count' => $roleCount,
                'closing_balance' => AccountBalance::amount($roleOpening + $roleCredit - $roleDebit),
            ];
        }

        return [
            'roles' => $listed,
            'entry_count' => $count,
            'opening_balance' => AccountBalance::amount($opening),
            'total_debit' => AccountBalance::amount($debit),
            'total_credit' => AccountBalance::amount($credit),
            'closing_balance' => AccountBalance::amount($opening + $credit - $debit),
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
