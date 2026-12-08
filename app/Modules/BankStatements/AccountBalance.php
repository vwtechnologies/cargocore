<?php

namespace App\Modules\BankStatements;

use App\Models\BankStatement;
use App\Models\PersonBankAccount;
use Carbon\CarbonImmutable;
use DateTimeInterface;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Works out each bank account's current balance from its opening balance and imported statements,
 * and checks it against the balance the bank printed on the latest statement.
 *
 * Calculated balance = opening balance + credits − debits of every imported row dated on or after the
 * opening balance date. Without an opening balance on the account, the earliest statement's own opening
 * balance (read from its balance column) is the starting point. All arithmetic is in whole cents.
 */
class AccountBalance
{
    /** Most mismatched rows listed for one account; the count still covers all of them. */
    private const ROW_SAMPLE = 5;

    /**
     * Balances for many accounts at once, for the statements overview.
     *
     * @param  Collection<int, PersonBankAccount>  $accounts
     * @return array<int, array<string, mixed>>
     */
    public static function forAccounts(Collection $accounts): array
    {
        $ids = $accounts->pluck('id')->all();
        if ($ids === []) {
            return [];
        }
        $statements = BankStatement::query()->whereIn('person_bank_account_id', $ids)
            ->orderBy('period_from')->orderBy('period_to')->orderBy('id')
            ->get(['id', 'person_bank_account_id', 'period_from', 'period_to', 'opening_balance', 'closing_balance'])
            ->groupBy('person_bank_account_id');
        $totals = self::totals($ids);

        return $accounts->mapWithKeys(fn (PersonBankAccount $account): array => [
            $account->id => self::summarise($account, $statements->get($account->id, collect()), $totals[$account->id] ?? ['credit' => 0, 'debit' => 0]),
        ])->all();
    }

    /**
     * One account's balance, with a check of every row's running balance.
     *
     * @return array<string, mixed>
     */
    public static function forAccount(PersonBankAccount $account): array
    {
        $summary = self::forAccounts(collect([$account]))[$account->id];
        $rows = self::runningBalanceMismatches($account);
        if ($rows['count'] > 0) {
            $summary['issues'][] = [
                'type' => 'rows',
                'message' => $rows['count'] === 1
                    ? '1 row does not follow on from the balance before it.'
                    : "{$rows['count']} rows do not follow on from the balance before them.",
                'rows' => $rows['sample'],
            ];
            if ($summary['status'] === 'reconciled') {
                $summary['status'] = 'review';
            }
        }

        return $summary;
    }

    /** Converts an amount such as "-1234.5" to whole cents, so totals never pick up rounding errors. */
    public static function cents(string|int|float|null $amount): int
    {
        if ($amount === null || $amount === '') {
            return 0;
        }
        $amount = (string) $amount;
        $negative = str_starts_with($amount, '-');
        [$whole, $fraction] = array_pad(explode('.', ltrim($amount, '-')), 2, '');

        return ($negative ? -1 : 1) * ((int) $whole * 100 + (int) substr(str_pad($fraction, 2, '0'), 0, 2));
    }

    public static function amount(int $cents): string
    {
        return ($cents < 0 ? '-' : '').intdiv(abs($cents), 100).'.'.str_pad((string) (abs($cents) % 100), 2, '0', STR_PAD_LEFT);
    }

    /**
     * Credits and debits per account, counting only rows on or after each account's opening balance date.
     *
     * @param  list<int>  $ids
     * @return array<int, array{credit: int, debit: int}>
     */
    private static function totals(array $ids): array
    {
        return DB::table('bank_statement_lines as lines')
            ->join('bank_statements as statements', 'statements.id', '=', 'lines.bank_statement_id')
            ->join('person_bank_accounts as accounts', 'accounts.id', '=', 'statements.person_bank_account_id')
            ->whereNull('statements.deleted_at')
            ->whereIn('statements.person_bank_account_id', $ids)
            ->where(fn ($query) => $query->whereNull('accounts.opening_balance')->orWhereNull('accounts.opening_balance_date')->orWhereColumn('lines.transaction_date', '>=', 'accounts.opening_balance_date'))
            ->groupBy('statements.person_bank_account_id')
            ->get(['statements.person_bank_account_id as account_id', DB::raw('COALESCE(SUM(lines.credit), 0) as credit'), DB::raw('COALESCE(SUM(lines.debit), 0) as debit')])
            ->mapWithKeys(fn (object $row): array => [(int) $row->account_id => ['credit' => self::cents($row->credit), 'debit' => self::cents($row->debit)]])
            ->all();
    }

    /**
     * @param  Collection<int, BankStatement>  $statements  in period order
     * @param  array{credit: int, debit: int}  $totals
     * @return array<string, mixed>
     */
    private static function summarise(PersonBankAccount $account, Collection $statements, array $totals): array
    {
        $openingDate = $account->opening_balance !== null ? $account->opening_balance_date?->format('Y-m-d') : null;
        $counted = $openingDate === null ? $statements->values() : $statements->filter(fn (BankStatement $statement): bool => $statement->period_to->format('Y-m-d') >= $openingDate)->values();
        $first = $counted->first();
        $latest = $counted->sortBy([fn (BankStatement $a, BankStatement $b): int => [$a->period_to, $a->id] <=> [$b->period_to, $b->id]])->last();

        if ($account->opening_balance !== null) {
            $opening = ['amount' => self::amount(self::cents($account->opening_balance)), 'date' => $openingDate, 'source' => 'account'];
        } elseif ($first?->opening_balance !== null) {
            $opening = ['amount' => self::amount(self::cents($first->opening_balance)), 'date' => $first->period_from->format('Y-m-d'), 'source' => 'statement'];
        } else {
            $opening = ['amount' => null, 'date' => null, 'source' => null];
        }

        $calculated = $opening['amount'] === null ? null : self::cents($opening['amount']) + $totals['credit'] - $totals['debit'];
        $bank = $latest?->closing_balance === null ? null : self::cents($latest->closing_balance);
        $difference = $calculated !== null && $bank !== null ? $bank - $calculated : null;
        $issues = self::periodIssues($counted, $account->opening_balance !== null ? $openingDate : null);

        $status = match (true) {
            $counted->isEmpty() => 'no-statements',
            $calculated === null => 'no-opening',
            $difference !== null && $difference !== 0 => 'mismatch',
            $issues !== [] => 'review',
            $bank === null => 'unverified',
            default => 'reconciled',
        };

        return [
            'status' => $status,
            'opening' => $opening,
            'total_credit' => self::amount($totals['credit']),
            'total_debit' => self::amount($totals['debit']),
            'calculated_balance' => $calculated === null ? null : self::amount($calculated),
            'bank_balance' => $bank === null ? null : self::amount($bank),
            'difference' => $difference === null ? null : self::amount($difference),
            'as_of' => $latest?->period_to->format('Y-m-d'),
            'statements_counted' => $counted->count(),
            'issues' => $issues,
        ];
    }

    /**
     * Missing days between statements, and statements whose opening balance is not the previous statement's
     * closing balance. Overlapping periods are fine: rows already imported are skipped when a statement is added.
     *
     * @param  Collection<int, BankStatement>  $statements  in period order
     * @return list<array{type: string, message: string}>
     */
    private static function periodIssues(Collection $statements, ?string $openingDate): array
    {
        $issues = [];
        $format = fn (DateTimeInterface|string $date): string => ($date instanceof DateTimeInterface ? CarbonImmutable::instance($date) : CarbonImmutable::parse($date))->format('d M Y');
        if ($openingDate !== null && ($first = $statements->first()) && $first->period_from->format('Y-m-d') > $openingDate) {
            $issues[] = ['type' => 'gap', 'message' => 'No statement from '.$format($openingDate).' (opening balance date) to '.$format($first->period_from->copy()->subDay()).'.'];
        }
        $previous = null;
        foreach ($statements as $statement) {
            if ($previous !== null) {
                $expectedStart = $previous->period_to->copy()->addDay();
                if ($statement->period_from->greaterThan($expectedStart)) {
                    $issues[] = ['type' => 'gap', 'message' => 'No statement from '.$format($expectedStart).' to '.$format($statement->period_from->copy()->subDay()).'.'];
                } elseif ($statement->period_from->equalTo($expectedStart) && $previous->closing_balance !== null && $statement->opening_balance !== null && self::cents($previous->closing_balance) !== self::cents($statement->opening_balance)) {
                    $issues[] = ['type' => 'carry', 'message' => 'The statement from '.$format($statement->period_from).' opens at '.self::amount(self::cents($statement->opening_balance)).', but the one before closed at '.self::amount(self::cents($previous->closing_balance)).'.'];
                }
            }
            if ($previous === null || $statement->period_to->greaterThan($previous->period_to)) {
                $previous = $statement;
            }
        }

        return $issues;
    }

    /**
     * Rows whose printed balance is not the row before it plus credit minus debit, within each statement. Rows
     * skipped on import as already on file leave a gap in the row numbers, and the check starts again after one.
     *
     * @return array{count: int, sample: list<array{statement_id: int, period: string, line_number: int, date: string, expected: string, actual: string}>}
     */
    private static function runningBalanceMismatches(PersonBankAccount $account): array
    {
        $count = 0;
        $sample = [];
        $previous = null;
        $statementId = null;
        $lineNumber = 0;
        $lines = DB::table('bank_statement_lines as lines')
            ->join('bank_statements as statements', 'statements.id', '=', 'lines.bank_statement_id')
            ->whereNull('statements.deleted_at')
            ->where('statements.person_bank_account_id', $account->id)
            ->orderBy('statements.period_from')->orderBy('statements.id')->orderBy('lines.line_number')
            ->select(['lines.bank_statement_id', 'lines.line_number', 'lines.transaction_date', 'lines.debit', 'lines.credit', 'lines.balance', 'statements.period_from', 'statements.period_to'])
            ->lazy(1000);
        foreach ($lines as $line) {
            if ($line->bank_statement_id !== $statementId || (int) $line->line_number !== $lineNumber + 1) {
                $statementId = $line->bank_statement_id;
                $previous = null;
            }
            $lineNumber = (int) $line->line_number;
            if ($line->balance === null) {
                $previous = null;

                continue;
            }
            $balance = self::cents($line->balance);
            if ($previous !== null) {
                $expected = $previous + self::cents($line->credit) - self::cents($line->debit);
                if ($expected !== $balance) {
                    $count++;
                    if (count($sample) < self::ROW_SAMPLE) {
                        $sample[] = [
                            'statement_id' => (int) $line->bank_statement_id,
                            'period' => CarbonImmutable::parse($line->period_from)->format('d M Y').' – '.CarbonImmutable::parse($line->period_to)->format('d M Y'),
                            'line_number' => (int) $line->line_number,
                            'date' => CarbonImmutable::parse($line->transaction_date)->format('Y-m-d'),
                            'expected' => self::amount($expected),
                            'actual' => self::amount($balance),
                        ];
                    }
                }
            }
            $previous = $balance;
        }

        return ['count' => $count, 'sample' => $sample];
    }
}
