<?php

namespace App\Modules\Cash;

use App\Models\CashAccount;
use App\Models\CashEntry;
use App\Models\LedgerEntry;
use App\Modules\BankStatements\AccountBalance;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Works out how much cash each cash account has. All arithmetic is in whole cents.
 *
 * Office cash = opening balance + cash received − cash paid, spent or handed out. Amanat = cash people were given
 * and have not yet returned or accounted for. Cash in Hand is the two together.
 *
 * Movements come from two places: cash entries, and cash payments on parties' khatas that name the cash account.
 */
class CashBalances
{
    /**
     * @param  Collection<int, CashAccount>  $accounts
     * @return array<int, array{opening: int, office: int, amanat: int, total: int, holders: array<int, int>}> holders are cents per person id, without settled people
     */
    public static function forAccounts(Collection $accounts): array
    {
        $ids = $accounts->modelKeys();
        if ($ids === []) {
            return [];
        }
        $rows = DB::query()->fromSub(self::movements($ids), 'movements')
            ->groupBy('cash_account_id', 'holder_id')
            ->selectRaw('cash_account_id, holder_id, SUM(office) AS office, SUM(amanat) AS amanat')
            ->get()->groupBy('cash_account_id');

        return $accounts->mapWithKeys(function (CashAccount $account) use ($rows): array {
            $opening = AccountBalance::cents($account->opening_balance);
            $office = $opening;
            $holders = [];
            foreach ($rows->get($account->id, []) as $row) {
                $office += AccountBalance::cents($row->office);
                if ($row->holder_id !== null) {
                    $holders[(int) $row->holder_id] = AccountBalance::cents($row->amanat);
                }
            }
            $holders = array_filter($holders);
            $amanat = array_sum($holders);

            return [$account->id => ['opening' => $opening, 'office' => $office, 'amanat' => $amanat, 'total' => $office + $amanat, 'holders' => $holders]];
        })->all();
    }

    /**
     * Every movement of the accounts, one row each: where it comes from (`cash`, `transfer_in` or `ledger`) and what
     * it adds to the office cash and to a person's amanat. A transfer between two of the accounts is two rows.
     *
     * @param  list<int>  $accountIds
     */
    public static function movements(array $accountIds): Builder
    {
        $effect = function (array $effects): string {
            $cases = array_map(fn (string $type, int $sign): string => "WHEN '{$type}' THEN ".($sign === 0 ? '0' : ($sign < 0 ? '-amount' : 'amount')), array_keys($effects), $effects);

            return 'CASE type '.implode(' ', $cases).' ELSE 0 END';
        };
        $holderTypes = "'".implode("', '", array_keys(CashEntry::HOLDER_EFFECT))."'";
        $entries = CashEntry::query()->whereIn('cash_account_id', $accountIds)
            ->selectRaw("'cash' AS source, id, entry_date, created_at, cash_account_id, CASE WHEN type IN ({$holderTypes}) THEN person_id END AS holder_id, ".$effect(CashEntry::OFFICE_EFFECT).' AS office, '.$effect(CashEntry::HOLDER_EFFECT).' AS amanat');
        $incoming = CashEntry::query()->whereIn('to_cash_account_id', $accountIds)->where('type', CashEntry::TRANSFER)
            ->selectRaw("'transfer_in' AS source, id, entry_date, created_at, to_cash_account_id AS cash_account_id, NULL AS holder_id, COALESCE(to_amount, amount) AS office, 0 AS amanat");
        $ledger = LedgerEntry::query()->whereIn('cash_account_id', $accountIds)
            ->selectRaw("'ledger' AS source, id, entry_date, created_at, cash_account_id, NULL AS holder_id, CASE WHEN entry_type = 'debit' THEN amount ELSE -amount END AS office, 0 AS amanat");

        return $entries->toBase()->unionAll($incoming->toBase())->unionAll($ledger->toBase());
    }

    /** Whether any money moved through the cash account, deleted entries included. */
    public static function isUsed(int $accountId): bool
    {
        return CashEntry::withTrashed()->where(fn ($query) => $query->where('cash_account_id', $accountId)->orWhere('to_cash_account_id', $accountId))->exists()
            || LedgerEntry::withTrashed()->where('cash_account_id', $accountId)->exists();
    }
}
