<?php

namespace App\Modules\Ledgers;

use App\Models\BankStatementLine;
use App\Models\LedgerEntry;
use App\Modules\BankStatements\AccountBalance;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Matches bank statement rows with payment entries. A row is unassigned until entries account for it, assigned once
 * they account for all of it, and partly assigned in between. Entries link to a row from the bank's side
 * (`bank_statement_line_id`) or, for a transfer, from the party's own account (`party_statement_line_id`).
 *
 * Money flows "in" to an account (a statement credit) or "out" of it (a statement debit). A party that sent money
 * (a debit entry) put it into the bank and took it out of the party's own account.
 */
class StatementMatching
{
    /** The flow on the bank's side for an entry type: the bank received what the party sent. */
    public static function bankFlow(string $entryType): string
    {
        return $entryType === 'debit' ? 'in' : 'out';
    }

    /** The flow on the party's own account for an entry type. */
    public static function partyFlow(string $entryType): string
    {
        return $entryType === 'debit' ? 'out' : 'in';
    }

    public static function flow(BankStatementLine $line): string
    {
        return $line->credit !== null ? 'in' : 'out';
    }

    public static function cents(BankStatementLine $line): int
    {
        return AccountBalance::cents($line->credit ?? $line->debit);
    }

    /**
     * Statement rows of an account that are still on file (their statement has not been deleted).
     *
     * @return Builder<BankStatementLine>
     */
    public static function lines(int $accountId): Builder
    {
        return BankStatementLine::query()
            ->whereHas('statement', fn (Builder $statements) => $statements->where('person_bank_account_id', $accountId));
    }

    /**
     * How much of each row entries already account for, in cents, leaving out one voucher's entries (the one being
     * saved, whose lines are about to be replaced).
     *
     * @param  list<int>  $lineIds
     * @return array<int, int>
     */
    public static function allocated(array $lineIds, ?int $exceptVoucherId = null): array
    {
        if ($lineIds === []) {
            return [];
        }
        $allocated = [];
        foreach (['bank_statement_line_id', 'party_statement_line_id'] as $column) {
            LedgerEntry::query()->whereIn($column, $lineIds)
                ->when($exceptVoucherId, fn (Builder $entries, int $voucher) => $entries->where(fn (Builder $query) => $query->whereNull('ledger_voucher_id')->orWhere('ledger_voucher_id', '!=', $voucher)))
                ->groupBy($column)
                ->get([$column.' as line_id', DB::raw('SUM(amount) as total')])
                ->each(function (LedgerEntry $row) use (&$allocated): void {
                    $lineId = (int) $row->getAttribute('line_id');
                    $allocated[$lineId] = ($allocated[$lineId] ?? 0) + AccountBalance::cents($row->getAttribute('total'));
                });
        }

        return $allocated;
    }

    /**
     * An unassigned row of the account on the date, flowing the given way, for exactly the amount: the earliest such
     * row, skipping rows already taken in this save.
     *
     * @param  list<int>  $taken
     */
    public static function findUnassigned(int $accountId, string $date, string $flow, int $cents, array $taken, ?int $exceptVoucherId): ?BankStatementLine
    {
        $amount = AccountBalance::amount($cents);
        $candidates = self::lines($accountId)
            ->whereDate('transaction_date', $date)
            ->where($flow === 'in' ? 'credit' : 'debit', $amount)
            ->whereNotIn('id', $taken ?: [0])
            ->orderBy('id')
            ->get();
        $allocated = self::allocated($candidates->modelKeys(), $exceptVoucherId);

        return $candidates->first(fn (BankStatementLine $line): bool => ($allocated[$line->id] ?? 0) === 0);
    }

    /**
     * Drops rows of a new statement that are already on file for the account: for each date, flow and amount, as
     * many rows as are already imported are taken to be the same transactions and skipped.
     *
     * @param  list<array{transaction_date: string, debit: ?string, credit: ?string}>  $rows
     * @return array{0: list<array<string, mixed>>, 1: int}
     */
    public static function withoutDuplicates(int $accountId, array $rows): array
    {
        $key = fn (string $date, ?string $credit, ?string $debit): string => $date.'|'.($credit !== null ? 'in' : 'out').'|'.AccountBalance::cents($credit ?? $debit);
        $onFile = [];
        self::lines($accountId)
            ->whereIn('transaction_date', array_values(array_unique(array_column($rows, 'transaction_date'))))
            ->get(['id', 'transaction_date', 'credit', 'debit'])
            ->each(function (BankStatementLine $line) use (&$onFile, $key): void {
                $lineKey = $key($line->transaction_date->format('Y-m-d'), $line->credit, $line->debit);
                $onFile[$lineKey] = ($onFile[$lineKey] ?? 0) + 1;
            });
        $kept = [];
        $skipped = 0;
        foreach ($rows as $row) {
            $rowKey = $key($row['transaction_date'], $row['credit'], $row['debit']);
            if (($onFile[$rowKey] ?? 0) > 0) {
                $onFile[$rowKey]--;
                $skipped++;

                continue;
            }
            $kept[] = $row;
        }

        return [$kept, $skipped];
    }

    /**
     * Links entries typed in before the statement arrived to the rows that account for them: first single entries
     * for exactly the row's amount, then combined-bank vouchers whose lines on this bank add up to it. Comments on
     * those entries are left as they are.
     *
     * @param  Collection<int, BankStatementLine>  $lines
     */
    public static function linkEntries(int $accountId, Collection $lines): int
    {
        $linked = 0;
        foreach ($lines as $line) {
            $flow = self::flow($line);
            $date = $line->transaction_date->format('Y-m-d');
            $amount = AccountBalance::amount(self::cents($line));
            $sides = [
                ['person_bank_account_id', 'bank_statement_line_id', $flow === 'in' ? 'debit' : 'credit'],
                ['party_bank_account_id', 'party_statement_line_id', $flow === 'in' ? 'credit' : 'debit'],
            ];
            foreach ($sides as [$accountColumn, $lineColumn, $entryType]) {
                $unlinked = fn (): Builder => LedgerEntry::query()->where($accountColumn, $accountId)->whereNull($lineColumn)
                    ->where('entry_type', $entryType)->whereDate('entry_date', $date);
                $entry = $unlinked()->where('amount', $amount)->orderBy('id')->first();
                if ($entry !== null) {
                    $entry->forceFill([$lineColumn => $line->id])->save();
                    $linked++;

                    continue 2;
                }
                $voucher = $unlinked()->whereNotNull('ledger_voucher_id')
                    ->whereHas('voucher', fn (Builder $vouchers) => $vouchers->where('combine_bank', true))
                    ->groupBy('ledger_voucher_id')
                    ->havingRaw('SUM(amount) = ?', [$amount])
                    ->orderBy('ledger_voucher_id')
                    ->value('ledger_voucher_id');
                if ($voucher !== null) {
                    $linked += $unlinked()->where('ledger_voucher_id', $voucher)->update([$lineColumn => $line->id]);

                    continue 2;
                }
            }
        }

        return $linked;
    }
}
