<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Money a sender sent to a receiver, filled in on the ledger entry form. A credit is posted to the receiver's
 * business role (money the person received); a debit is posted to the sender's business role (money the person sent).
 * The bank account, company and business role always belong to the person whose ledger the entry is on.
 */
class LedgerEntry extends Record
{
    /** Ways the money can be paid, in the order the form offers them. */
    public const PAYMENT_MODES = ['cash' => 'Cash', 'cheque' => 'Cheque', 'card' => 'Card'];

    /** Whether the person whose ledger it is received the money or sent it. */
    public const ENTRY_TYPES = ['credit' => 'Received', 'debit' => 'Sent'];

    /** The person whose ledger the entry is on. */
    public function ledgerPersonId(): int
    {
        return $this->entry_type === 'debit' ? $this->sender_person_id : $this->receiver_person_id;
    }

    protected function casts(): array
    {
        return [
            ...parent::casts(),
            'entry_date' => 'date:Y-m-d',
        ];
    }

    public function sender(): BelongsTo
    {
        return $this->belongsTo(Person::class, 'sender_person_id');
    }

    public function receiver(): BelongsTo
    {
        return $this->belongsTo(Person::class, 'receiver_person_id');
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function businessRole(): BelongsTo
    {
        return $this->belongsTo(PersonClassification::class, 'person_classification_id');
    }

    public function bankAccount(): BelongsTo
    {
        return $this->belongsTo(PersonBankAccount::class, 'person_bank_account_id');
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }
}
