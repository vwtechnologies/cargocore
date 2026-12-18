<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A cheque the company received from a party or issued to one. It is only a record until it clears: clearing posts
 * it to the party's khata as a one-line voucher (`ledger_voucher_id`), paid by cheque.
 *
 * - A received cheque is In Hand, then Deposited into one of our accounts (`deposit_account_id`), then Cleared. It
 *   can bounce (and be deposited again), be returned to the party, or be cancelled.
 * - An issued cheque is drawn on one of our accounts (`person_bank_account_id`). It is Issued, then Presented by the
 *   payee, then Cleared. It can bounce, be stopped or be cancelled.
 * - The clearing type says whether the money goes through inter-bank clearing (the cheque's bank differs from the
 *   bank it is deposited into, so it takes about a working day) or moves within the same bank.
 */
class Cheque extends Record
{
    public const DIRECTIONS = ['Received', 'Issued'];

    public const CROSSINGS = ['Crossed', 'Open'];

    public const CLEARING_TYPES = ['Clearing', 'Same bank'];

    /** Every stage, with its label. */
    public const STAGES = [
        'in_hand' => 'In Hand', 'issued' => 'Issued', 'deposited' => 'Deposited', 'presented' => 'Presented', 'cleared' => 'Cleared',
        'bounced' => 'Bounced', 'returned' => 'Returned', 'stopped' => 'Stopped', 'cancelled' => 'Cancelled',
    ];

    /** Stages a cheque can no longer move on from, except by undoing the last step. */
    public const CLOSED_STAGES = ['cleared', 'returned', 'stopped', 'cancelled'];

    /** How long a cheque stays valid after its date, in months. */
    public const VALID_MONTHS = 6;

    protected function casts(): array
    {
        return [
            ...parent::casts(),
            'cheque_date' => 'date:Y-m-d',
            'received_on' => 'date:Y-m-d',
            'stage_date' => 'date:Y-m-d',
            'deposited_on' => 'date:Y-m-d',
            'cleared_on' => 'date:Y-m-d',
        ];
    }

    public function isIssued(): bool
    {
        return $this->direction === 'Issued';
    }

    /** The stage a new cheque starts in. */
    public static function firstStage(string $direction): string
    {
        return $direction === 'Issued' ? 'issued' : 'in_hand';
    }

    /** Whether the cheque is still waiting to be deposited (received) or presented (issued). */
    public function isWaiting(): bool
    {
        return in_array($this->stage, ['in_hand', 'issued', 'bounced'], true);
    }

    /**
     * Whether a cheque from one bank goes through clearing when deposited into an account at another.
     * Null when either bank is unknown.
     */
    public static function clearingTypeFor(?int $chequeBankId, ?PersonBankAccount $account): ?string
    {
        $accountBankId = $account?->branch?->bank_id;
        if ($chequeBankId === null || $accountBankId === null) {
            return null;
        }

        return (int) $accountBankId === $chequeBankId ? 'Same bank' : 'Clearing';
    }

    public function country(): BelongsTo
    {
        return $this->belongsTo(Country::class);
    }

    public function bank(): BelongsTo
    {
        return $this->belongsTo(Bank::class);
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(BankBranch::class, 'bank_branch_id');
    }

    public function chequeAccount(): BelongsTo
    {
        return $this->belongsTo(PersonBankAccount::class, 'person_bank_account_id');
    }

    public function depositAccount(): BelongsTo
    {
        return $this->belongsTo(PersonBankAccount::class, 'deposit_account_id');
    }

    public function party(): BelongsTo
    {
        return $this->belongsTo(Person::class, 'party_person_id');
    }

    public function khata(): BelongsTo
    {
        return $this->belongsTo(PersonClassification::class, 'person_classification_id');
    }

    public function voucher(): BelongsTo
    {
        return $this->belongsTo(LedgerVoucher::class, 'ledger_voucher_id');
    }
}
