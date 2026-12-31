<?php

namespace App\Modules\Cheques;

use App\Models\Bank;
use App\Models\BankBranch;
use App\Models\Cheque;
use App\Models\PersonBankAccount;
use App\Models\PersonClassification;
use App\Modules\Shared\DomainRules;

/**
 * Checks a cheque saved through the form, and fills in what the form doesn't send.
 *
 * - The bank must be in the chosen country, the branch at the bank, and the cheque account at the bank.
 * - The khata is optional (the cheque may be split between other parties' khatas), but must be one of the party's.
 * - The amount can't drop below what the split lines already add up to.
 * - An issued cheque is drawn on one of our accounts. A received cheque may name one of our accounts to deposit it
 *   into; the clearing type then follows from the two banks. Without one it is Online when one of our active
 *   accounts is at the cheque's bank, otherwise Clearing.
 * - The same cheque (bank, account number, cheque number) can't be entered twice in the same direction.
 * - Once deposited, the account it went into is fixed; once cleared, the amount, party and khata are fixed too,
 *   because the khata entry depends on them. Undo the step on the cheque to change them.
 */
class ChequeRules
{
    /** Fields fixed from each stage on, because a step already used them. */
    private const LOCKED = [
        'deposited' => ['direction', 'deposit_account_id', 'clearing_type'],
        'presented' => ['direction', 'person_bank_account_id'],
        'cleared' => ['direction', 'deposit_account_id', 'clearing_type', 'person_bank_account_id', 'amount', 'party_person_id', 'person_classification_id'],
    ];

    /**
     * @param  array<string, mixed>  $data
     */
    public static function check(array &$data, ?Cheque $cheque): void
    {
        foreach (['direction' => Cheque::DIRECTIONS, 'crossing' => Cheque::CROSSINGS] as $key => $options) {
            if (! in_array($data[$key] ?? null, $options, true)) {
                DomainRules::fail($key, 'Select one of: '.implode(', ', $options).'.');
            }
        }
        if (! empty($data['clearing_type']) && ! in_array($data['clearing_type'], Cheque::CLEARING_TYPES, true)) {
            DomainRules::fail('clearing_type', 'Select Clearing or Online.');
        }
        if (bccomp((string) $data['amount'], '0', 2) <= 0) {
            DomainRules::fail('amount', 'Enter an amount greater than zero.');
        }
        $issued = $data['direction'] === 'Issued';

        $bank = Bank::findOrFail($data['bank_id']);
        if ($bank->country_id !== null && (int) $bank->country_id !== (int) $data['country_id']) {
            DomainRules::fail('bank_id', 'This bank is in another country.');
        }
        if (! empty($data['bank_branch_id']) && (int) BankBranch::findOrFail($data['bank_branch_id'])->bank_id !== $bank->id) {
            DomainRules::fail('bank_branch_id', 'This branch belongs to another bank.');
        }

        if (! empty($data['person_classification_id'])) {
            $khata = PersonClassification::with('association')->findOrFail($data['person_classification_id']);
            if ((int) $khata->association?->person_id !== (int) $data['party_person_id']) {
                DomainRules::fail('person_classification_id', 'Select one of the party\'s khatas.');
            }
        }
        if ($cheque?->isSplit() && bccomp((string) $data['amount'], $cheque->splitTotal(), 2) < 0) {
            DomainRules::fail('amount', 'The split between parties adds up to '.number_format((float) $cheque->splitTotal(), 2).'. Change the split first.');
        }

        $account = empty($data['person_bank_account_id']) ? null : PersonBankAccount::with('branch')->findOrFail($data['person_bank_account_id']);
        if ($account !== null && (int) $account->branch?->bank_id !== $bank->id) {
            DomainRules::fail('person_bank_account_id', 'This account is at another bank.');
        }
        if ($issued && ($account === null || ! $account->is_our_account)) {
            DomainRules::fail('person_bank_account_id', 'Select our account the cheque is drawn on.');
        }

        if ($issued) {
            $data['deposit_account_id'] = null;
        } elseif (! empty($data['deposit_account_id'])) {
            $deposit = PersonBankAccount::with('branch')->findOrFail($data['deposit_account_id']);
            if (! $deposit->is_our_account) {
                DomainRules::fail('deposit_account_id', 'Select one of our own accounts.');
            }
            $data['clearing_type'] = Cheque::clearingTypeFor($bank->id, $deposit) ?? ($data['clearing_type'] ?? null);
        } else {
            $data['clearing_type'] = Cheque::clearingTypeAtBank($bank->id);
        }

        $duplicate = Cheque::query()->whereKeyNot($cheque?->id ?? 0)->where('direction', $data['direction'])->where('bank_id', $bank->id)
            ->where('cheque_number', trim((string) $data['cheque_number']))->where('account_number', $data['account_number'] ?? null)->first();
        if ($duplicate !== null) {
            DomainRules::fail('cheque_number', "This cheque is already entered ({$duplicate->code}).");
        }

        if ($cheque === null) {
            $data['stage'] = Cheque::firstStage($data['direction']);
            $data['received_on'] ??= now()->toDateString();

            return;
        }
        foreach (self::LOCKED[$cheque->stage] ?? [] as $key) {
            $stored = $cheque->getAttribute($key);
            $changed = $key === 'amount' ? bccomp((string) $data[$key], (string) $stored, 2) !== 0 : (string) ($data[$key] ?? '') !== (string) $stored;
            if (array_key_exists($key, $data) && $changed) {
                $label = $key === 'clearing_type' ? 'the clearing type' : 'this';
                DomainRules::fail($key, 'This cheque is '.mb_strtolower(Cheque::STAGES[$cheque->stage]).", so {$label} can't be changed. Undo the last step on the cheque first.");
            }
        }
        if ($data['direction'] !== $cheque->direction && $cheque->lastPresentation() !== null) {
            DomainRules::fail('direction', 'This cheque was already presented at the bank, so this can\'t be changed. Undo the last step on the cheque first.');
        }
        if ($data['direction'] !== $cheque->direction && $cheque->stage === Cheque::firstStage($cheque->direction)) {
            $data['stage'] = Cheque::firstStage($data['direction']);
        }
    }
}
