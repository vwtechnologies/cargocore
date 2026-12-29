<?php

namespace App\Modules\Cash;

use App\Models\CashAccount;
use App\Models\CashEntry;
use App\Models\LedgerEntry;
use App\Models\User;
use App\Modules\Access\FieldAccess;
use App\Modules\BankStatements\AccountBalance;
use App\Modules\Ledgers\Vouchers;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * One cash account's book: every movement in date order with the office cash and amanat after it. For one person it
 * is the history of the amanat they hold, with what they hold after each entry.
 */
class CashBook
{
    /** Rows shown per page. */
    public const PER_PAGE = 50;

    private const ORDER = 'entry_date, created_at, source, id';

    public function __construct(private CashAccount $account, private User $user) {}

    /** Whether the user may see cash balances: a balance would give away a hidden opening balance or amount. */
    public static function showsBalances(User $user): bool
    {
        return $user->permits('cash-accounts.view')
            && FieldAccess::access($user, 'cash-accounts', 'opening_balance') !== FieldAccess::HIDDEN
            && FieldAccess::access($user, 'cash-entries', 'amount') !== FieldAccess::HIDDEN;
    }

    /**
     * @param  array{from?: ?string, to?: ?string, person_id?: ?int, order?: ?string, page?: ?int}  $filters
     * @return array{summary: array<string, string>, entries: list<array<string, mixed>>, page: LengthAwarePaginator<int, object>}
     */
    public function read(array $filters): array
    {
        $person = isset($filters['person_id']) ? (int) $filters['person_id'] : null;
        $order = ($filters['order'] ?? 'asc') === 'desc' ? 'desc' : 'asc';
        $rows = DB::query()->fromSub(
            DB::query()->fromSub(CashBalances::movements([$this->account->id]), 'movements')
                ->selectRaw('movements.*, SUM(office) OVER (ORDER BY '.self::ORDER.') AS office_running, SUM(amanat) OVER (ORDER BY '.self::ORDER.') AS amanat_running, SUM(amanat) OVER (PARTITION BY holder_id ORDER BY '.self::ORDER.') AS holder_running'),
            'book',
        )->when($person !== null, fn (Builder $query) => $query->where('holder_id', $person));
        $page = (clone $rows)
            ->when($filters['from'] ?? null, fn (Builder $query, string $from) => $query->where('entry_date', '>=', $from))
            ->when($filters['to'] ?? null, fn (Builder $query, string $to) => $query->where('entry_date', '<=', $to))
            ->orderBy('entry_date', $order)->orderBy('created_at', $order)->orderBy('source', $order)->orderBy('id', $order)
            ->paginate(self::PER_PAGE, ['*'], 'page', (int) ($filters['page'] ?? 1));

        return [
            'summary' => $person === null ? $this->summary($filters) : $this->personSummary($person, $filters),
            'entries' => $this->describe(collect($page->items())),
            'page' => $page,
        ];
    }

    /**
     * The balances before and after the period, and what came in and went out of Cash in Hand in between. Giving or
     * returning amanat only moves cash between the office and a person, so it is neither.
     *
     * @param  array<string, mixed>  $filters
     * @return array<string, string>
     */
    private function summary(array $filters): array
    {
        $opening = AccountBalance::cents($this->account->opening_balance);
        $before = isset($filters['from']) ? $this->totals(['<', $filters['from']]) : ['office' => 0, 'amanat' => 0, 'in' => 0, 'out' => 0];
        $through = $this->totals(isset($filters['to']) ? ['<=', $filters['to']] : null);
        $openingOffice = $opening + $before['office'];
        $closingOffice = $opening + $through['office'];

        return array_map(AccountBalance::amount(...), [
            'opening_office' => $openingOffice,
            'opening_amanat' => $before['amanat'],
            'opening_total' => $openingOffice + $before['amanat'],
            'total_in' => $through['in'] - $before['in'],
            'total_out' => $through['out'] - $before['out'],
            'closing_office' => $closingOffice,
            'closing_amanat' => $through['amanat'],
            'closing_total' => $closingOffice + $through['amanat'],
        ]);
    }

    /**
     * What the person held before and after the period, and what they were given, returned and spent in between.
     *
     * @param  array<string, mixed>  $filters
     * @return array<string, string>
     */
    private function personSummary(int $person, array $filters): array
    {
        $entries = fn () => CashEntry::query()->where('cash_account_id', $this->account->id)->where('person_id', $person)->whereIn('type', array_keys(CashEntry::HOLDER_EFFECT));
        $byType = $entries()
            ->when($filters['from'] ?? null, fn ($query, string $from) => $query->where('entry_date', '>=', $from))
            ->when($filters['to'] ?? null, fn ($query, string $to) => $query->where('entry_date', '<=', $to))
            ->groupBy('type')->selectRaw('type, SUM(amount) AS total')->pluck('total', 'type')
            ->map(fn (mixed $total): int => AccountBalance::cents($total));
        $opening = 0;
        if (isset($filters['from'])) {
            foreach ($entries()->where('entry_date', '<', $filters['from'])->groupBy('type')->selectRaw('type, SUM(amount) AS total')->pluck('total', 'type') as $type => $total) {
                $opening += CashEntry::HOLDER_EFFECT[$type] * AccountBalance::cents($total);
            }
        }
        $given = $byType[CashEntry::AMANAT_GIVEN] ?? 0;
        $returned = $byType[CashEntry::AMANAT_RETURNED] ?? 0;
        $spent = $byType[CashEntry::AMANAT_SPENT] ?? 0;

        return array_map(AccountBalance::amount(...), [
            'opening_held' => $opening, 'given' => $given, 'returned' => $returned, 'spent' => $spent, 'held' => $opening + $given - $returned - $spent,
        ]);
    }

    /**
     * @param  array{0: string, 1: string}|null  $date  a comparison with the entry date
     * @return array{office: int, amanat: int, in: int, out: int}
     */
    private function totals(?array $date): array
    {
        $row = DB::query()->fromSub(CashBalances::movements([$this->account->id]), 'movements')
            ->when($date, fn (Builder $query) => $query->where('entry_date', ...$date))
            ->selectRaw('SUM(office) AS office, SUM(amanat) AS amanat, SUM(GREATEST(office + amanat, 0)) AS money_in, SUM(GREATEST(-(office + amanat), 0)) AS money_out')
            ->first();

        return ['office' => AccountBalance::cents($row->office), 'amanat' => AccountBalance::cents($row->amanat), 'in' => AccountBalance::cents($row->money_in), 'out' => AccountBalance::cents($row->money_out)];
    }

    /**
     * The rows as the book shows them. A row the user may not open shows its amounts, because they are part of the
     * balance, but not whose money it is or what it was for.
     *
     * @param  Collection<int, object>  $rows
     * @return list<array<string, mixed>>
     */
    private function describe(Collection $rows): array
    {
        $entries = CashEntry::with(CashEntry::DETAIL_RELATIONS)->findMany($rows->where('source', '!=', 'ledger')->pluck('id'))->keyBy('id');
        $payments = LedgerEntry::with(['sender:id,name', 'receiver:id,name', 'creator:id,name', 'company:id,name', 'businessRole.businessType:id,name'])
            ->findMany($rows->where('source', 'ledger')->pluck('id'))->keyBy('id');
        $opening = AccountBalance::cents($this->account->opening_balance);

        return $rows->map(function (object $row) use ($entries, $payments, $opening): array {
            $office = $opening + AccountBalance::cents($row->office_running);
            $amanat = AccountBalance::cents($row->amanat_running);

            return [
                'key' => $row->source.'-'.$row->id,
                'entry_date' => substr((string) $row->entry_date, 0, 10),
                'office_change' => AccountBalance::amount(AccountBalance::cents($row->office)),
                'amanat_change' => AccountBalance::amount(AccountBalance::cents($row->amanat)),
                'office_balance' => AccountBalance::amount($office),
                'amanat_balance' => AccountBalance::amount($amanat),
                'total_balance' => AccountBalance::amount($office + $amanat),
                'held' => $row->holder_id === null ? null : AccountBalance::amount(AccountBalance::cents($row->holder_running)),
                ...($row->source === 'ledger' ? $this->payment($payments[$row->id]) : $this->entry($entries[$row->id], $row->source === 'transfer_in')),
            ];
        })->values()->all();
    }

    /** @return array{cash_entry_id: ?int, voucher_id: null, label: string, details: ?string, notes: ?string, entered_by: ?string} */
    private function entry(CashEntry $entry, bool $incoming): array
    {
        if (! $this->user->permits('cash-entries.view')) {
            return ['cash_entry_id' => null, 'voucher_id' => null, 'label' => 'Cash entry', 'details' => null, 'notes' => null, 'entered_by' => null];
        }
        $shown = fn (string $field, ?string $value): ?string => FieldAccess::access($this->user, 'cash-entries', $field) === FieldAccess::HIDDEN ? null : $value;
        $details = match ($entry->type) {
            CashEntry::TRANSFER => $incoming ? $shown('cash_account_id', 'From '.$entry->cashAccount?->name) : $shown('to_cash_account_id', 'To '.$entry->toCashAccount?->name),
            CashEntry::BANK_WITHDRAWAL, CashEntry::BANK_DEPOSIT => $shown('person_bank_account_id', Vouchers::accountLabel($entry->bankAccount)),
            default => implode(' · ', array_filter([$shown('person_id', $entry->person?->displayName()), $shown('expense_category_id', $entry->expenseCategory?->name)])),
        };

        return [
            'cash_entry_id' => $entry->id,
            'voucher_id' => null,
            'label' => $entry->type,
            'details' => $details ?: null,
            'notes' => $shown('notes', $entry->notes),
            'entered_by' => $entry->creator?->name,
        ];
    }

    /** @return array{cash_entry_id: null, voucher_id: ?int, label: string, details: ?string, notes: ?string, entered_by: ?string} */
    private function payment(LedgerEntry $entry): array
    {
        $received = $entry->entry_type === 'debit';
        $visible = $this->user->permits('ledgers.view');

        return [
            'cash_entry_id' => null,
            'voucher_id' => $visible ? $entry->ledger_voucher_id : null,
            'label' => $received ? 'Received from Party' : 'Paid to Party',
            'details' => $visible ? implode(' · ', array_filter([($received ? $entry->sender : $entry->receiver)?->name, $entry->businessRole?->businessType?->name, $entry->company?->name])) : null,
            'notes' => $visible ? $entry->notes : null,
            'entered_by' => $visible ? $entry->creator?->name : null,
        ];
    }
}
