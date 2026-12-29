<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One line of a payment voucher, posted to a party's account (khata): a business role the party has in a company.
 * A debit is money the party sent, a credit money the party received. `person_bank_account_id` is the bank the money
 * went through (its owner is the other person on the entry); `party_bank_account_id` is the party's own account,
 * for transfers between two bank accounts. Entries link to the statement rows they account for.
 *
 * A transfer between two accounts of the same holder is two entries on the holder's khata, with the holder on both
 * sides: one paid out of the first account and one received into the second. The received one points at the paid-out
 * one through `transfer_entry_id`.
 */
class LedgerEntry extends Record
{
    /** Ways the money can be paid, in the order the form offers them. */
    public const PAYMENT_MODES = ['cash' => 'Cash', 'bank' => 'Bank transfer', 'cheque' => 'Cheque', 'card' => 'Card'];

    /** Whether the person whose ledger it is received the money or sent it. */
    public const ENTRY_TYPES = ['credit' => 'Received', 'debit' => 'Sent'];

    /**
     * How a ledger shows each entry, from the company's point of view: money the company received from the party
     * (the party's stored debit) is a credit, and money the company paid the party (the party's stored credit) is a
     * debit.
     */
    public const LEDGER_TYPES = ['credit' => 'Received', 'debit' => 'Paid'];

    /** The stored entry type behind a ledger type. The two views are opposite sides of the same money. */
    public static function storedType(string $ledgerType): string
    {
        return $ledgerType === 'credit' ? 'debit' : 'credit';
    }

    /** Whether the entry is one side of a transfer between two accounts of the same holder. */
    public function isTransfer(): bool
    {
        return $this->sender_person_id !== null && $this->sender_person_id === $this->receiver_person_id;
    }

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

    /** The party's own bank account, when the money left or reached the party through it. */
    public function partyBankAccount(): BelongsTo
    {
        return $this->belongsTo(PersonBankAccount::class, 'party_bank_account_id');
    }

    /** The cash account the money went into or came out of, on a cash payment. */
    public function cashAccount(): BelongsTo
    {
        return $this->belongsTo(CashAccount::class);
    }

    public function voucher(): BelongsTo
    {
        return $this->belongsTo(LedgerVoucher::class, 'ledger_voucher_id');
    }

    /** The statement row on the bank's side that this entry accounts for. */
    public function bankStatementLine(): BelongsTo
    {
        return $this->belongsTo(BankStatementLine::class);
    }

    /** The statement row on the party's own bank account that this entry accounts for. */
    public function partyStatementLine(): BelongsTo
    {
        return $this->belongsTo(BankStatementLine::class, 'party_statement_line_id');
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }
}
