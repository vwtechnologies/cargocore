<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\BankStatement;
use App\Models\BankStatementLine;
use App\Models\LedgerEntry;
use App\Models\PersonBankAccount;
use App\Modules\Access\Access;
use App\Modules\BankStatements\AccountBalance;
use App\Modules\Ledgers\LedgerControls;
use App\Modules\Ledgers\StatementMatching;
use App\Modules\Shared\Audit;
use App\Modules\Shared\DomainRules;
use App\Modules\Shared\VisibleRecords;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Bank statements imported for one account. The browser reads the CSV / PDF and maps its columns;
 * the server checks every transaction row, keeps the original file and stores the rows.
 */
class BankStatementController extends Controller
{
    /** Most transaction rows accepted in one statement. */
    public const MAX_LINES = 20000;

    /** How much of a statement row the ledger entries linked to it account for, as SQL over `bank_statement_lines`. */
    private const ASSIGNED = '(SELECT COALESCE(SUM(ledger_entries.amount), 0) FROM ledger_entries WHERE ledger_entries.deleted_at IS NULL AND (ledger_entries.bank_statement_line_id = bank_statement_lines.id OR ledger_entries.party_statement_line_id = bank_statement_lines.id))';

    /** Statement rows shown per page on the bank transactions list. */
    public const TRANSACTIONS_PER_PAGE = 100;

    private const AMOUNT = 'regex:/^-?\d{1,17}(\.\d{1,2})?$/';

    /** Relations a statement summary reads its importer and person from. */
    private const SUMMARY_RELATIONS = ['importer:id,name', 'person.linkedPeople'];

    /**
     * Every bank account the user can see, with its categories, how many statements it has and how many of them
     * were imported under each category, for the Bank Statements overview page.
     */
    public function accounts(Request $request): JsonResponse
    {
        Access::authorize($request->user(), 'person-accounts', 'view');
        Access::authorize($request->user(), 'bank-statements', 'view');
        $accounts = $this->accountColumns(Access::query('bank-accounts', $request->user()))
            ->with('person.linkedPeople')
            ->withCount('statements')
            ->withMax('statements', 'period_to')
            ->withMax('statements', 'created_at')
            ->withCasts(['statements_max_created_at' => 'datetime'])
            ->orderBy('account_title')->orderBy('id')
            ->get();
        $balances = AccountBalance::forAccounts($accounts);
        $categoryCounts = BankStatement::whereIn('person_bank_account_id', $accounts->modelKeys())->whereNotNull('category')
            ->groupBy('person_bank_account_id', 'category')
            ->selectRaw('person_bank_account_id, category, COUNT(*) AS statements')
            ->get()
            ->groupBy('person_bank_account_id')
            ->map(fn ($rows) => $rows->mapWithKeys(fn (BankStatement $row): array => [$row->category => (int) $row->getAttribute('statements')]));

        return response()->json(['data' => $accounts->map(fn (PersonBankAccount $account): array => collect($account->toArray())->except('person')->all() + [
            'person_name' => $account->person?->displayName(),
            'balance' => $balances[$account->id],
            'statement_categories' => (object) ($categoryCounts[$account->id] ?? collect())->all(),
        ])]);
    }

    /**
     * What a statement can be imported for once a person is chosen: the person's active bank accounts and their
     * account categories. Inactive people and accounts are never offered for a new import.
     */
    public function importOptions(Request $request, int $person): JsonResponse
    {
        Access::authorize($request->user(), 'person-accounts', 'view');
        Access::authorize($request->user(), 'bank-statements', 'create');
        $record = Access::query('people', $request->user())->with('linkedPeople')->findOrFail($person);
        abort_unless(VisibleRecords::apply(Access::query('people', $request->user()), 'people')->whereKey($record->id)->exists(), 422, 'This person is inactive. Statements can only be imported for an active person.');
        $accounts = $this->accountColumns(VisibleRecords::apply(Access::query('bank-accounts', $request->user()), 'bank-accounts'))
            ->where('person_id', $record->id)
            ->orderBy('account_title')->orderBy('id')
            ->get();

        return response()->json(['data' => [
            'person' => ['id' => $record->id, 'name' => $record->name, 'display_name' => $record->displayName()],
            'accounts' => $accounts,
        ]]);
    }

    /** The account's current balance worked out from its opening balance and imported statements, with any problems found. */
    public function balance(Request $request, int $account): JsonResponse
    {
        return response()->json(['data' => AccountBalance::forAccount($this->account($request, $account, 'view'))]);
    }

    /**
     * The account's statement rows with how much of each is assigned to parties in the ledger: unassigned rows wait
     * for someone to pick the party and account (khata), assigned rows show the entries that account for them.
     */
    public function transactions(Request $request, int $account): JsonResponse
    {
        $this->account($request, $account, 'view');
        $filters = $request->validate([
            'status' => ['nullable', 'string', Rule::in(['all', 'unassigned', 'partial', 'assigned'])],
            'flow' => ['nullable', 'string', Rule::in(['in', 'out'])],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
            'search' => ['nullable', 'string', 'max:100'],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);
        $assigned = self::ASSIGNED;
        $lineAmount = 'COALESCE(bank_statement_lines.credit, bank_statement_lines.debit)';
        $query = StatementMatching::lines($account)
            ->select('bank_statement_lines.*')
            ->selectRaw("{$assigned} AS assigned_total")
            ->when($filters['flow'] ?? null, fn (Builder $lines, string $flow) => $lines->whereNotNull($flow === 'in' ? 'credit' : 'debit'))
            ->when($filters['from'] ?? null, fn (Builder $lines, string $from) => $lines->where('transaction_date', '>=', $from))
            ->when($filters['to'] ?? null, fn (Builder $lines, string $to) => $lines->where('transaction_date', '<=', $to))
            ->when(trim((string) ($filters['search'] ?? '')) !== '', function (Builder $lines) use ($filters): void {
                $term = '%'.addcslashes(trim($filters['search']), '%_\\').'%';
                $lines->where(fn (Builder $query) => $query->where('description', 'like', $term)->orWhere('reference', 'like', $term)
                    ->orWhere('credit', 'like', $term)->orWhere('debit', 'like', $term));
            })
            ->when(($filters['status'] ?? 'all') !== 'all', fn (Builder $lines) => match ($filters['status']) {
                'unassigned' => $lines->whereRaw("{$assigned} = 0"),
                'partial' => $lines->whereRaw("{$assigned} > 0")->whereRaw("{$assigned} < {$lineAmount}"),
                'assigned' => $lines->whereRaw("{$assigned} >= {$lineAmount}"),
            })
            ->orderByDesc('transaction_date')->orderByDesc('bank_statement_id')->orderByDesc('line_number');
        $page = $query->paginate(self::TRANSACTIONS_PER_PAGE, ['*'], 'page', (int) ($filters['page'] ?? 1));
        $lineIds = collect($page->items())->pluck('id')->all();
        $entries = LedgerEntry::query()
            ->where(fn (Builder $query) => $query->whereIn('bank_statement_line_id', $lineIds ?: [0])->orWhereIn('party_statement_line_id', $lineIds ?: [0]))
            ->with(['sender:id,name', 'receiver:id,name', 'company:id,name', 'businessRole.businessType:id,name'])
            ->orderBy('id')->get();
        $counts = StatementMatching::lines($account)
            ->selectRaw("SUM({$assigned} = 0) AS unassigned, SUM({$assigned} > 0 AND {$assigned} < {$lineAmount}) AS `partial`, SUM({$assigned} >= {$lineAmount}) AS assigned")
            ->toBase()->first();

        return response()->json([
            'data' => collect($page->items())->map(function (BankStatementLine $line) use ($entries): array {
                $total = StatementMatching::cents($line);
                $assigned = AccountBalance::cents($line->getAttribute('assigned_total'));

                return [
                    'id' => $line->id,
                    'bank_statement_id' => $line->bank_statement_id,
                    'line_number' => $line->line_number,
                    'transaction_date' => $line->transaction_date->format('Y-m-d'),
                    'description' => $line->description,
                    'reference' => $line->reference,
                    'flow' => StatementMatching::flow($line),
                    'amount' => AccountBalance::amount($total),
                    'balance' => $line->balance,
                    'assigned' => AccountBalance::amount($assigned),
                    'remaining' => AccountBalance::amount(max(0, $total - $assigned)),
                    'status' => $assigned === 0 ? 'unassigned' : ($assigned < $total ? 'partial' : 'assigned'),
                    'entries' => $entries->filter(fn (LedgerEntry $entry): bool => $entry->bank_statement_line_id === $line->id || $entry->party_statement_line_id === $line->id)
                        ->map(fn (LedgerEntry $entry): array => $this->linkedEntry($entry))->values()->all(),
                ];
            })->values(),
            'meta' => [
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'total' => $page->total(),
                'per_page' => $page->perPage(),
                'counts' => ['unassigned' => (int) ($counts->unassigned ?? 0), 'partial' => (int) ($counts->partial ?? 0), 'assigned' => (int) ($counts->assigned ?? 0)],
                'can_assign' => $request->user()->permits('ledgers.create'),
            ],
        ]);
    }

    /** Ledger entries through the account that no statement row accounts for yet, newest first. */
    public function unmatched(Request $request, int $account): JsonResponse
    {
        $this->account($request, $account, 'view');
        $entries = $this->unmatchedEntries($account)
            ->with(['sender:id,name', 'receiver:id,name', 'company:id,name', 'businessRole.businessType:id,name'])
            ->orderByDesc('entry_date')->orderByDesc('id')
            ->limit(self::TRANSACTIONS_PER_PAGE)->get();

        return response()->json(['data' => $entries->map(fn (LedgerEntry $entry): array => $this->linkedEntry($entry) + [
            'entry_date' => $entry->entry_date->format('Y-m-d'),
            'flow' => (int) $entry->person_bank_account_id === $account ? StatementMatching::bankFlow($entry->entry_type) : StatementMatching::partyFlow($entry->entry_type),
        ])->values()]);
    }

    /**
     * The account's balance up to a date as the bank shows it and as the ledger shows it, with what still needs
     * sorting out: statement rows not yet assigned and entries the bank statement does not show.
     */
    public function reconciliation(Request $request, int $account): JsonResponse
    {
        $bankAccount = $this->account($request, $account, 'view');
        $through = $request->validate(['through' => ['nullable', 'date_format:Y-m-d']])['through'] ?? LedgerControls::today()->format('Y-m-d');
        $opening = AccountBalance::forAccount($bankAccount)['opening'];
        $since = $opening['date'];
        $statementTotals = StatementMatching::lines($account)
            ->where('transaction_date', '<=', $through)
            ->when($since, fn (Builder $lines, string $date) => $lines->where('transaction_date', '>=', $date))
            ->toBase()->selectRaw('COALESCE(SUM(credit), 0) AS credit, COALESCE(SUM(debit), 0) AS debit')->first();
        $ledgerIn = $ledgerOut = 0;
        foreach ([['person_bank_account_id', 'debit'], ['party_bank_account_id', 'credit']] as [$column, $inType]) {
            LedgerEntry::query()->where($column, $account)->where('entry_date', '<=', $through)
                ->when($since, fn (Builder $entries, string $date) => $entries->where('entry_date', '>=', $date))
                ->groupBy('entry_type')->get(['entry_type', DB::raw('SUM(amount) AS total')])
                ->each(function (LedgerEntry $row) use ($inType, &$ledgerIn, &$ledgerOut): void {
                    $cents = AccountBalance::cents($row->getAttribute('total'));
                    $row->entry_type === $inType ? $ledgerIn += $cents : $ledgerOut += $cents;
                });
        }
        $assigned = self::ASSIGNED;
        $unassigned = StatementMatching::lines($account)->where('transaction_date', '<=', $through)
            ->whereRaw("{$assigned} < COALESCE(credit, debit)")
            ->toBase()->selectRaw("COUNT(*) AS `rows`, COALESCE(SUM(COALESCE(credit, debit) - {$assigned}), 0) AS amount")->first();
        $notOnStatement = $this->unmatchedEntries($account)->where('entry_date', '<=', $through)
            ->toBase()->selectRaw('COUNT(*) AS `rows`, COALESCE(SUM(amount), 0) AS amount')->first();
        $start = $opening['amount'] === null ? null : AccountBalance::cents($opening['amount']);
        $bankBalance = $start === null ? null : $start + AccountBalance::cents($statementTotals->credit) - AccountBalance::cents($statementTotals->debit);
        $ledgerBalance = $start === null ? null : $start + $ledgerIn - $ledgerOut;
        $controls = LedgerControls::current();

        return response()->json(['data' => [
            'through' => $through,
            'opening' => $opening,
            'statement_balance' => $bankBalance === null ? null : AccountBalance::amount($bankBalance),
            'ledger_balance' => $ledgerBalance === null ? null : AccountBalance::amount($ledgerBalance),
            'difference' => $bankBalance === null ? null : AccountBalance::amount($bankBalance - $ledgerBalance),
            'statement_in' => AccountBalance::amount(AccountBalance::cents($statementTotals->credit)),
            'statement_out' => AccountBalance::amount(AccountBalance::cents($statementTotals->debit)),
            'ledger_in' => AccountBalance::amount($ledgerIn),
            'ledger_out' => AccountBalance::amount($ledgerOut),
            'unassigned_rows' => (int) $unassigned->rows,
            'unassigned_amount' => AccountBalance::amount(AccountBalance::cents($unassigned->amount)),
            'entries_not_on_statement' => (int) $notOnStatement->rows,
            'entries_not_on_statement_amount' => AccountBalance::amount(AccountBalance::cents($notOnStatement->amount)),
            'controls' => $controls,
            'can_close' => $request->user()->permits('bank-statements.create'),
        ]]);
    }

    public function index(Request $request, int $account): JsonResponse
    {
        $this->account($request, $account, 'view');

        return response()->json(['data' => BankStatement::with(self::SUMMARY_RELATIONS)->where('person_bank_account_id', $account)
            ->orderByDesc('period_from')->orderByDesc('id')->get()->map(fn (BankStatement $statement): array => $this->summary($statement))]);
    }

    public function show(Request $request, int $account, int $statement): JsonResponse
    {
        $this->account($request, $account, 'view');
        $record = BankStatement::with([...self::SUMMARY_RELATIONS, 'lines'])->where('person_bank_account_id', $account)->findOrFail($statement);

        return response()->json(['data' => $this->summary($record) + ['lines' => $record->lines]]);
    }

    public function store(Request $request, int $account): JsonResponse
    {
        $bankAccount = $this->account($request, $account, 'create');
        if (! VisibleRecords::apply(Access::query('bank-accounts', $request->user()), 'bank-accounts')->whereKey($bankAccount->id)->exists()) {
            DomainRules::fail('person_bank_account_id', 'This bank account is inactive. Statements can only be imported into an active bank account.');
        }
        $allowedCategories = array_values(array_filter(PersonBankAccount::CATEGORIES, fn (string $category): bool => (bool) $bankAccount->{$category}));
        if ($allowedCategories === []) {
            DomainRules::fail('category', 'This bank account has no account category. Edit the bank account and tick its account categories first.');
        }
        $data = $request->validate([
            'person_id' => ['required', 'integer'],
            'file' => ['required', 'file', 'max:10240', 'extensions:csv,txt,pdf'],
            'period_from' => ['required', 'date_format:Y-m-d'],
            'period_to' => ['required', 'date_format:Y-m-d', 'after_or_equal:period_from'],
            'category' => ['required', 'string', Rule::in($allowedCategories)],
            'notes' => ['nullable', 'string', 'max:1000'],
            'column_mapping' => ['nullable', 'json', 'max:5000'],
            'lines' => ['required', 'json'],
        ], [
            'category.required' => 'Select the account category (type of money) this statement is for.',
            'category.in' => 'Select one of the categories linked to this bank account.',
            'file.extensions' => 'Upload a CSV or PDF bank statement.',
            'person_id.required' => 'Select the person this statement is for.',
        ]);
        if ((int) $bankAccount->person_id !== (int) $data['person_id']) {
            DomainRules::fail('person_id', 'This bank account is not linked to the selected person. Link the person on the bank account first.');
        }
        if (! VisibleRecords::apply(Access::query('people', $request->user()), 'people')->whereKey($data['person_id'])->exists()) {
            DomainRules::fail('person_id', 'This person is inactive. Statements can only be imported for an active person.');
        }
        $file = $request->file('file');
        $contents = (string) file_get_contents($file->getRealPath());
        $isPdf = str_starts_with($contents, '%PDF-');
        abort_if(strtolower($file->getClientOriginalExtension()) === 'pdf' && ! $isPdf, 422, 'The file is not a valid PDF.');
        abort_if(! $isPdf && ! mb_check_encoding($contents, 'UTF-8') && preg_match('/[\x00-\x08\x0E-\x1F]/', $contents), 422, 'The CSV file could not be read as text.');
        $lines = $this->lines((string) $data['lines'], $data['period_from'], $data['period_to']);
        $sha256 = hash('sha256', $contents);
        $path = 'bank-statements/'.$account.'/'.Str::uuid().($isPdf ? '.pdf' : '.csv');
        Storage::disk('local')->put($path, $contents);
        try {
            [$statement, $linked] = DB::transaction(function () use ($bankAccount, $data, $file, $contents, $isPdf, $lines, $sha256, $path, $request): array {
                PersonBankAccount::whereKey($bankAccount->id)->lockForUpdate()->first();
                $first = $lines[0];
                $last = $lines[array_key_last($lines)];
                [$lines, $duplicates] = StatementMatching::withoutDuplicates($bankAccount->id, $lines);
                abort_if($lines === [], 422, 'Every transaction in this statement is already imported for this bank account, so there is nothing new to add.');
                $statement = BankStatement::create([
                    'person_bank_account_id' => $bankAccount->id,
                    'person_id' => (int) $data['person_id'],
                    'period_from' => $data['period_from'],
                    'period_to' => $data['period_to'],
                    'category' => $data['category'],
                    'original_name' => mb_substr(basename($file->getClientOriginalName()), 0, 240),
                    'path' => $path,
                    'mime_type' => $isPdf ? 'application/pdf' : 'text/csv',
                    'size' => strlen($contents),
                    'sha256' => $sha256,
                    'line_count' => count($lines),
                    'duplicate_count' => $duplicates,
                    'total_debit' => $this->sum(array_column($lines, 'debit')),
                    'total_credit' => $this->sum(array_column($lines, 'credit')),
                    'opening_balance' => $first['balance'] === null ? null : AccountBalance::amount(AccountBalance::cents($first['balance']) - AccountBalance::cents($first['credit']) + AccountBalance::cents($first['debit'])),
                    'closing_balance' => $last['balance'],
                    'column_mapping' => isset($data['column_mapping']) ? json_decode($data['column_mapping'], true) : null,
                    'notes' => $data['notes'] ?? null,
                    'imported_by' => $request->user()->id,
                ]);
                foreach (array_chunk($lines, 500) as $chunk) {
                    $statement->lines()->insert(array_map(fn (array $line): array => $line + ['bank_statement_id' => $statement->id], $chunk));
                }
                $linked = StatementMatching::linkEntries($bankAccount->id, $statement->lines()->orderBy('line_number')->get());
                Audit::record('import', 'bank-statements', $statement->id, [], collect($statement->toArray())->only(['person_bank_account_id', 'person_id', 'period_from', 'period_to', 'category', 'original_name', 'line_count', 'duplicate_count', 'total_debit', 'total_credit'])->all() + ['entries_linked' => $linked], label: $bankAccount->account_title);

                return [$statement, $linked];
            });
        } catch (\Throwable $exception) {
            Storage::disk('local')->delete($path);
            throw $exception;
        }

        return response()->json(['data' => $this->summary($statement->load(self::SUMMARY_RELATIONS)) + ['entries_linked' => $linked]], 201);
    }

    public function download(Request $request, int $account, int $statement): StreamedResponse
    {
        $this->account($request, $account, 'view');
        $record = BankStatement::where('person_bank_account_id', $account)->findOrFail($statement);
        abort_unless(Storage::disk('local')->exists($record->path), 404, 'The statement file is unavailable.');
        Audit::record('download', 'bank-statements', $record->id);

        return Storage::disk('local')->download($record->path, $record->original_name, ['Content-Type' => $record->mime_type, 'X-Content-Type-Options' => 'nosniff', 'Cache-Control' => 'private, no-store']);
    }

    public function destroy(Request $request, int $account, int $statement): Response
    {
        $this->account($request, $account, 'delete');
        $request->validate(['version' => 'required|integer']);

        return DB::transaction(function () use ($request, $account, $statement): Response {
            $record = BankStatement::where('person_bank_account_id', $account)->lockForUpdate()->findOrFail($statement);
            abort_if($record->version !== $request->integer('version'), 409, 'This statement changed. Reload before deleting.');
            $before = collect($record->toArray())->only(['person_bank_account_id', 'period_from', 'period_to', 'original_name', 'line_count'])->all();
            $lineIds = $record->lines()->pluck('id')->all();
            $unlinked = 0;
            foreach (array_chunk($lineIds, 1000) as $chunk) {
                foreach (['bank_statement_line_id', 'party_statement_line_id'] as $column) {
                    $unlinked += LedgerEntry::whereIn($column, $chunk)->update([$column => null]);
                }
            }
            $record->delete();
            Audit::record('delete', 'bank-statements', $record->id, $before, ['entries_unlinked' => $unlinked]);

            return response()->noContent();
        });
    }

    /**
     * Entries through the account, on the bank side or as the party's own account, that no statement row accounts for.
     *
     * @return Builder<LedgerEntry>
     */
    private function unmatchedEntries(int $account): Builder
    {
        return LedgerEntry::query()->where(fn (Builder $query) => $query
            ->where(fn (Builder $bank) => $bank->where('person_bank_account_id', $account)->whereNull('bank_statement_line_id'))
            ->orWhere(fn (Builder $party) => $party->where('party_bank_account_id', $account)->whereNull('party_statement_line_id')));
    }

    /**
     * @return array{id: int, voucher_id: ?int, party_name: ?string, company_name: ?string, role_name: ?string, amount: string, bank_comment: ?string, party_comment: ?string}
     */
    private function linkedEntry(LedgerEntry $entry): array
    {
        return [
            'id' => $entry->id,
            'voucher_id' => $entry->ledger_voucher_id,
            'party_name' => ($entry->isTransfer() ? 'Transfer · ' : '').($entry->entry_type === 'debit' ? $entry->sender : $entry->receiver)?->name,
            'company_name' => $entry->company?->name,
            'role_name' => $entry->businessRole?->businessType?->name,
            'amount' => AccountBalance::amount(AccountBalance::cents($entry->amount)),
            'bank_comment' => $entry->bank_comment,
            'party_comment' => $entry->notes,
        ];
    }

    /**
     * Bank account columns the statement pages show, with the branch and bank names.
     *
     * @param  Builder<PersonBankAccount>  $query
     * @return Builder<PersonBankAccount>
     */
    private function accountColumns(Builder $query): Builder
    {
        return $query
            ->select(['id', 'person_id', 'account_title', 'short_title', 'account_number', 'iban', 'account_type', 'status', 'bank_branch_id', 'opening_balance', 'opening_balance_date', ...PersonBankAccount::CATEGORIES])
            ->selectSub('select name from bank_branches where bank_branches.id = person_bank_accounts.bank_branch_id', 'branch_name')
            ->selectSub('select banks.name from banks join bank_branches on bank_branches.bank_id = banks.id where bank_branches.id = person_bank_accounts.bank_branch_id', 'bank_name')
            ->selectSub('select banks.short_name from banks join bank_branches on bank_branches.bank_id = banks.id where bank_branches.id = person_bank_accounts.bank_branch_id', 'bank_short_name');
    }

    private function account(Request $request, int $account, string $action): PersonBankAccount
    {
        Access::authorize($request->user(), 'person-accounts', 'view');
        Access::authorize($request->user(), 'bank-statements', $action);

        return Access::query('bank-accounts', $request->user())->findOrFail($account);
    }

    /**
     * Checks every mapped transaction row; a row error names the statement row so the user can find it.
     *
     * @return list<array{line_number: int, transaction_date: string, value_date: ?string, description: string, reference: ?string, debit: ?string, credit: ?string, balance: ?string}>
     */
    private function lines(string $json, string $from, string $to): array
    {
        $rows = json_decode($json, true);
        abort_unless(is_array($rows) && array_is_list($rows), 422, 'The statement rows could not be read.');
        abort_if($rows === [], 422, 'The statement has no transaction rows to import.');
        abort_if(count($rows) > self::MAX_LINES, 422, 'A statement can have at most '.self::MAX_LINES.' transaction rows.');
        $validator = Validator::make(['lines' => $rows], [
            'lines.*' => ['array:transaction_date,value_date,description,reference,debit,credit,balance'],
            'lines.*.transaction_date' => ['required', 'date_format:Y-m-d', 'after_or_equal:'.$from, 'before_or_equal:'.$to],
            'lines.*.value_date' => ['nullable', 'date_format:Y-m-d'],
            'lines.*.description' => ['required', 'string', 'max:1000'],
            'lines.*.reference' => ['nullable', 'string', 'max:100'],
            'lines.*.debit' => ['nullable', 'required_without:lines.*.credit', 'string', self::AMOUNT, 'not_regex:/^-/'],
            'lines.*.credit' => ['nullable', 'required_without:lines.*.debit', 'string', self::AMOUNT, 'not_regex:/^-/'],
            'lines.*.balance' => ['nullable', 'string', self::AMOUNT],
        ], [
            'lines.*.transaction_date.after_or_equal' => 'Row :position: the date is before the statement period.',
            'lines.*.transaction_date.before_or_equal' => 'Row :position: the date is after the statement period.',
            'lines.*.transaction_date.*' => 'Row :position: the transaction date is missing or invalid.',
            'lines.*.description.*' => 'Row :position: the description is missing or too long.',
            'lines.*.debit.required_without' => 'Row :position: enter a debit or a credit amount.',
            'lines.*.credit.required_without' => 'Row :position: enter a debit or a credit amount.',
            'lines.*.*' => 'Row :position: :attribute is invalid.',
        ]);
        $validator->validate();

        if ($rows[0]['transaction_date'] > $rows[array_key_last($rows)]['transaction_date']) {
            $rows = array_reverse($rows);
        }

        return array_map(fn (array $row, int $index): array => [
            'line_number' => $index + 1,
            'transaction_date' => $row['transaction_date'],
            'value_date' => $row['value_date'] ?? null,
            'description' => $row['description'],
            'reference' => ($row['reference'] ?? '') === '' ? null : $row['reference'],
            'debit' => $row['debit'] ?? null,
            'credit' => $row['credit'] ?? null,
            'balance' => $row['balance'] ?? null,
        ], $rows, array_keys($rows));
    }

    /**
     * @param  list<?string>  $amounts
     */
    private function sum(array $amounts): string
    {
        return AccountBalance::amount(array_sum(array_map(AccountBalance::cents(...), $amounts)));
    }

    /**
     * @return array<string, mixed>
     */
    private function summary(BankStatement $statement): array
    {
        return collect($statement->toArray())->except(['lines', 'importer', 'person', 'person_classification_id'])->all() + [
            'imported_by_name' => $statement->importer?->name,
            'person_name' => $statement->person?->displayName(),
        ];
    }
}
