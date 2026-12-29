<?php

namespace App\Modules\BankStatements;

use App\Models\PersonBankAccount;
use App\Models\User;
use App\Modules\Access\Access;
use App\Modules\Access\FieldAccess;
use App\Modules\Shared\VisibleRecords;

/** The summed balances of each company's active bank accounts, from their statements, kept apart by currency. */
class CompanyBankBalances
{
    /**
     * Balances in cents per company and currency, or null when the user may not see bank accounts or their balances.
     * An account with no statements counts its opening balance, and one with no currency counts as PKR.
     *
     * @param  list<int>  $companyIds
     * @return array<int, array<string, array{cents: int, accounts: int}>>|null
     */
    public static function byCurrency(User $user, array $companyIds): ?array
    {
        if (! $user->permits('person-accounts.view') || FieldAccess::access($user, 'bank-accounts', 'opening_balance') === FieldAccess::HIDDEN) {
            return null;
        }
        $accounts = VisibleRecords::apply(Access::query('bank-accounts', $user), 'bank-accounts')
            ->whereIn('company_id', $companyIds ?: [0])
            ->get();
        $balances = AccountBalance::forAccounts($accounts);
        $totals = [];
        foreach ($accounts as $account) {
            /** @var PersonBankAccount $account */
            $balance = $balances[$account->id]['calculated_balance'] ?? $balances[$account->id]['bank_balance'] ?? $account->opening_balance;
            $currency = $account->currency ?: 'PKR';
            $totals[$account->company_id][$currency] ??= ['cents' => 0, 'accounts' => 0];
            $totals[$account->company_id][$currency]['cents'] += AccountBalance::cents($balance);
            $totals[$account->company_id][$currency]['accounts']++;
        }

        return $totals;
    }
}
