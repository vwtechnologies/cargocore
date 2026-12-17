<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * The lines saved together on the payment entry form. "received" means the bank (or cash) received the money from
 * the parties; "paid" means it paid them. With `combine_bank` every line goes through the same bank, so one deposit
 * can be split across parties and accounts; with `combine_party` every line is for the same party, so one party's
 * payment can be spread across banks.
 */
class LedgerVoucher extends Record
{
    /**
     * Which way the money moved, from the bank's (or cash's) side. A transfer moves money between two bank accounts
     * of the same holder: it leaves the first (`person_bank_account_id`) and reaches the second
     * (`party_bank_account_id`), with no khata.
     */
    public const DIRECTIONS = ['received' => 'Received', 'paid' => 'Paid', 'transfer' => 'Transfer'];

    protected function casts(): array
    {
        return [
            ...parent::casts(),
            'entry_date' => 'date:Y-m-d',
            'combine_bank' => 'boolean',
            'combine_party' => 'boolean',
        ];
    }

    /**
     * The ledger entry type of each line: the party sent the money the bank received, and received what it paid.
     * A transfer is a credit, so the money flows out of the first account and into the second.
     */
    public function entryType(): string
    {
        return self::entryTypeFor($this->direction);
    }

    public static function entryTypeFor(string $direction): string
    {
        return $direction === 'received' ? 'debit' : 'credit';
    }

    public function entries(): HasMany
    {
        return $this->hasMany(LedgerEntry::class)->orderBy('id');
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function editor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by');
    }
}
