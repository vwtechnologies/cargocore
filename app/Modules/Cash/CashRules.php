<?php

namespace App\Modules\Cash;

use App\Models\CashAccount;
use App\Models\CashEntry;
use App\Models\User;
use App\Modules\BankStatements\AccountBalance;
use App\Modules\Ledgers\LedgerControls;
use App\Modules\Shared\DomainRules;

/**
 * Checks cash accounts and cash entries saved through their forms, and clears what the entry's type doesn't use.
 *
 * - A cash account keeps one currency. It can't change once money moved through the account.
 * - Each type asks for its own details: the person for amanat, the category for spending, the bank for a withdrawal
 *   or deposit, and the other cash account for a transfer.
 * - A transfer stays inside one company. Cash given to another company goes through that company's khata instead.
 * - Money can't be added, changed or removed on a closed or backdated date. The notes and category still can.
 * - Spending more than there is only shows a negative balance: the entry form warns about it, but it is saved.
 */
class CashRules
{
    /** Fields that move money, which are fixed once the entry's date is closed or backdated. */
    private const MONEY_FIELDS = ['entry_date', 'type', 'cash_account_id', 'to_cash_account_id', 'person_id', 'person_bank_account_id', 'amount', 'to_amount'];

    /**
     * @param  array<string, mixed>  $data
     */
    public static function checkAccount(array &$data, ?CashAccount $account): void
    {
        if (! in_array($data['currency'] ?? null, CashAccount::CURRENCIES, true)) {
            DomainRules::fail('currency', 'Select one of: '.implode(', ', CashAccount::CURRENCIES).'.');
        }
        $data['opening_balance'] = AccountBalance::amount(AccountBalance::cents($data['opening_balance'] ?? null));
        if (AccountBalance::cents($data['opening_balance']) < 0) {
            DomainRules::fail('opening_balance', 'The opening balance can\'t be negative.');
        }
        $name = mb_strtolower(trim((string) $data['name']));
        if (CashAccount::query()->where('company_id', $data['company_id'])->whereKeyNot($account?->id ?? 0)->whereRaw('LOWER(TRIM(name)) = ?', [$name])->exists()) {
            DomainRules::fail('name', 'This company already has a cash account with this name.');
        }
        if ($account === null) {
            return;
        }
        $changesCurrency = $account->currency !== $data['currency'];
        $changesCompany = (int) $account->company_id !== (int) $data['company_id'];
        if (($changesCurrency || $changesCompany) && CashBalances::isUsed($account->id)) {
            DomainRules::fail($changesCurrency ? 'currency' : 'company_id', 'This can\'t be changed because the cash account already has entries. Add another cash account instead.');
        }
    }

    /**
     * @param  array<string, mixed>  $data
     */
    public static function checkEntry(array &$data, ?CashEntry $entry, User $user): void
    {
        $type = $data['type'] ?? null;
        if (! in_array($type, CashEntry::TYPES, true)) {
            DomainRules::fail('type', 'Select one of: '.implode(', ', CashEntry::TYPES).'.');
        }
        if (AccountBalance::cents($data['amount']) <= 0) {
            DomainRules::fail('amount', 'Enter an amount greater than zero.');
        }
        $needed = [
            'person_id' => [isset(CashEntry::HOLDER_EFFECT[$type]), 'Select the person the amanat is with.'],
            'expense_category_id' => [in_array($type, CashEntry::EXPENSE_TYPES, true), 'Select what the money was spent on.'],
            'person_bank_account_id' => [in_array($type, CashEntry::BANK_TYPES, true), 'Select the bank account.'],
            'to_cash_account_id' => [$type === CashEntry::TRANSFER, 'Select the cash account the money goes to.'],
        ];
        foreach ($needed as $key => [$used, $message]) {
            if (! $used) {
                $data[$key] = null;
            } elseif (empty($data[$key])) {
                DomainRules::fail($key, $message);
            }
        }
        self::checkTransfer($data, $type);
        self::checkDates($data, $entry);
        $data['created_by'] = $entry === null ? $user->id : $entry->created_by;
        $data['updated_by'] = $user->id;
    }

    /** Refuses deleting or restoring an entry whose date is closed or backdated. */
    public static function assertDateOpen(CashEntry $entry, string $action): void
    {
        $restriction = LedgerControls::restriction($entry->entry_date->format('Y-m-d'));
        if ($restriction !== null) {
            DomainRules::fail('record', "{$restriction}, so this entry can't be {$action}.");
        }
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private static function checkTransfer(array &$data, string $type): void
    {
        if ($type !== CashEntry::TRANSFER) {
            $data['to_amount'] = null;

            return;
        }
        if ((int) $data['to_cash_account_id'] === (int) $data['cash_account_id']) {
            DomainRules::fail('to_cash_account_id', 'Select a different cash account.');
        }
        $from = CashAccount::findOrFail($data['cash_account_id']);
        $to = CashAccount::findOrFail($data['to_cash_account_id']);
        if ((int) $from->company_id !== (int) $to->company_id) {
            DomainRules::fail('to_cash_account_id', 'Both cash accounts must belong to the same company. Record cash given to another company on its khata instead.');
        }
        if ($from->currency === $to->currency) {
            $data['to_amount'] = null;
        } elseif (AccountBalance::cents($data['to_amount'] ?? null) <= 0) {
            DomainRules::fail('to_amount', "Enter the {$to->currency} amount received in {$to->name}.");
        }
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private static function checkDates(array $data, ?CashEntry $entry): void
    {
        if ($data['entry_date'] > LedgerControls::today()->format('Y-m-d')) {
            DomainRules::fail('entry_date', 'The date can\'t be in the future.');
        }
        if ($entry !== null && ! self::movesMoney($data, $entry)) {
            return;
        }
        $restriction = LedgerControls::restriction($data['entry_date']);
        if ($restriction !== null) {
            DomainRules::fail('entry_date', "{$restriction}, so cash can't be entered or changed on this date.");
        }
        $oldRestriction = $entry === null ? null : LedgerControls::restriction($entry->entry_date->format('Y-m-d'));
        if ($oldRestriction !== null) {
            DomainRules::fail('entry_date', "{$oldRestriction}, so only the notes and category of this entry can be changed.");
        }
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private static function movesMoney(array $data, CashEntry $entry): bool
    {
        $values = fn (callable $value): array => array_map(fn (string $key): string => match ($key) {
            'entry_date', 'type' => (string) $value($key),
            'amount', 'to_amount' => (string) AccountBalance::cents($value($key)),
            default => (string) (int) $value($key),
        }, self::MONEY_FIELDS);

        return $values(fn (string $key): mixed => $data[$key] ?? null)
            !== $values(fn (string $key): mixed => $key === 'entry_date' ? $entry->entry_date->format('Y-m-d') : $entry->getAttribute($key));
    }
}
