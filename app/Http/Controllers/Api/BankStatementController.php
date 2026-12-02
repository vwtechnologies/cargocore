<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\BankStatement;
use App\Models\Person;
use App\Models\PersonBankAccount;
use App\Models\PersonClassification;
use App\Modules\Access\Access;
use App\Modules\BankStatements\AccountBalance;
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

    private const AMOUNT = 'regex:/^-?\d{1,17}(\.\d{1,2})?$/';

    /** Relations a statement summary reads its importer, person and business role from. */
    private const SUMMARY_RELATIONS = ['importer:id,name', 'person.linkedPeople', 'businessRole.association.company', 'businessRole.businessType'];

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
     * What a statement can be imported for once a person is chosen: the person's bank accounts
     * and the person's active business roles, one per company and role.
     */
    public function importOptions(Request $request, int $person): JsonResponse
    {
        Access::authorize($request->user(), 'person-accounts', 'view');
        Access::authorize($request->user(), 'bank-statements', 'create');
        $record = Access::query('people', $request->user())->with('linkedPeople')->findOrFail($person);
        $accounts = $this->accountColumns(Access::query('bank-accounts', $request->user()))
            ->where('person_id', $record->id)
            ->orderByDesc('status')->orderBy('account_title')->orderBy('id')
            ->get();
        $roles = $this->businessRoles($request, $record->id)
            ->with(['association.company:id,name', 'businessType:id,name'])
            ->get()
            ->sortBy(fn (PersonClassification $role): string => mb_strtolower($this->roleName($role)))
            ->values();

        return response()->json(['data' => [
            'person' => ['id' => $record->id, 'name' => $record->name, 'display_name' => $record->displayName()],
            'accounts' => $accounts,
            'roles' => $roles->map(fn (PersonClassification $role): array => [
                'id' => $role->id,
                'company_id' => $role->association->company_id,
                'company_name' => $role->association->company?->name,
                'business_type_id' => $role->business_type_id,
                'business_type_name' => $role->businessType?->name,
                'name' => $this->roleName($role),
            ]),
        ]]);
    }

    /** The account's current balance worked out from its opening balance and imported statements, with any problems found. */
    public function balance(Request $request, int $account): JsonResponse
    {
        return response()->json(['data' => AccountBalance::forAccount($this->account($request, $account, 'view'))]);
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
        $allowedCategories = array_values(array_filter(PersonBankAccount::CATEGORIES, fn (string $category): bool => (bool) $bankAccount->{$category}));
        $data = $request->validate([
            'person_id' => ['required', 'integer'],
            'person_classification_id' => ['required', 'integer'],
            'file' => ['required', 'file', 'max:10240', 'extensions:csv,txt,pdf'],
            'period_from' => ['required', 'date_format:Y-m-d'],
            'period_to' => ['required', 'date_format:Y-m-d', 'after_or_equal:period_from'],
            'category' => [$allowedCategories ? 'required' : 'prohibited', 'nullable', 'string', Rule::in($allowedCategories)],
            'notes' => ['nullable', 'string', 'max:1000'],
            'column_mapping' => ['nullable', 'json', 'max:5000'],
            'lines' => ['required', 'json'],
        ], [
            'category.required' => 'Select the account category (type of money) this statement is for.',
            'category.in' => 'Select one of the categories linked to this bank account.',
            'category.prohibited' => 'This bank account has no categories, so the statement cannot have one.',
            'file.extensions' => 'Upload a CSV or PDF bank statement.',
            'person_id.required' => 'Select the person this statement is for.',
            'person_classification_id.required' => 'Select the business role this statement is for.',
        ]);
        if ((int) $bankAccount->person_id !== (int) $data['person_id']) {
            DomainRules::fail('person_id', 'This bank account is not linked to the selected person. Link the person on the bank account first.');
        }
        Access::query('people', $request->user())->findOrFail($data['person_id']);
        if (! $this->businessRoles($request, (int) $data['person_id'])->whereKey($data['person_classification_id'])->exists()) {
            DomainRules::fail('person_classification_id', 'Select an active business role of the selected person.');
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
            $statement = DB::transaction(function () use ($bankAccount, $data, $file, $contents, $isPdf, $lines, $sha256, $path, $request): BankStatement {
                PersonBankAccount::whereKey($bankAccount->id)->lockForUpdate()->first();
                abort_if(BankStatement::where('person_bank_account_id', $bankAccount->id)->where('sha256', $sha256)->exists(), 409, 'This statement file has already been imported for this bank account.');
                $overlap = BankStatement::where('person_bank_account_id', $bankAccount->id)->where('period_from', '<=', $data['period_to'])->where('period_to', '>=', $data['period_from'])->orderBy('period_from')->first();
                abort_if($overlap !== null, 409, 'This period overlaps the statement for '.$overlap?->period_from->format('d M Y').' – '.$overlap?->period_to->format('d M Y').' already imported for this account. Delete that statement first, or change the period, so no transaction is counted twice in the balance.');
                $first = $lines[0];
                $last = $lines[array_key_last($lines)];
                $statement = BankStatement::create([
                    'person_bank_account_id' => $bankAccount->id,
                    'person_id' => (int) $data['person_id'],
                    'person_classification_id' => (int) $data['person_classification_id'],
                    'period_from' => $data['period_from'],
                    'period_to' => $data['period_to'],
                    'category' => $data['category'] ?? null,
                    'original_name' => mb_substr(basename($file->getClientOriginalName()), 0, 240),
                    'path' => $path,
                    'mime_type' => $isPdf ? 'application/pdf' : 'text/csv',
                    'size' => strlen($contents),
                    'sha256' => $sha256,
                    'line_count' => count($lines),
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
                Audit::record('import', 'bank-statements', $statement->id, [], collect($statement->toArray())->only(['person_bank_account_id', 'person_id', 'person_classification_id', 'period_from', 'period_to', 'category', 'original_name', 'line_count', 'total_debit', 'total_credit'])->all(), label: $bankAccount->account_title);

                return $statement;
            });
        } catch (\Throwable $exception) {
            Storage::disk('local')->delete($path);
            throw $exception;
        }

        return response()->json(['data' => $this->summary($statement->load(self::SUMMARY_RELATIONS))], 201);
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
            $record->delete();
            Audit::record('delete', 'bank-statements', $record->id, $before);

            return response()->noContent();
        });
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
            ->selectSub('select banks.name from banks join bank_branches on bank_branches.bank_id = banks.id where bank_branches.id = person_bank_accounts.bank_branch_id', 'bank_name');
    }

    /**
     * The person's active business roles, through the person's active company associations.
     *
     * @return Builder<PersonClassification>
     */
    private function businessRoles(Request $request, int $person): Builder
    {
        return VisibleRecords::apply(Access::query('classifications', $request->user()), 'classifications')
            ->whereHas('association', fn (Builder $association) => $association->where('person_id', $person));
    }

    /** "Company · Role" for a business role. */
    private function roleName(PersonClassification $role): string
    {
        return trim(($role->association?->company?->name ?? 'Unavailable company').' · '.($role->businessType?->name ?? 'Unavailable role'));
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
        return collect($statement->toArray())->except(['lines', 'importer', 'person', 'business_role'])->all() + [
            'imported_by_name' => $statement->importer?->name,
            'person_name' => $statement->person?->displayName(),
            'business_role_name' => $statement->businessRole ? $this->roleName($statement->businessRole) : null,
        ];
    }
}
