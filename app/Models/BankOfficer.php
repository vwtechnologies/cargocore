<?php

namespace App\Models;

use App\Models\Concerns\HasDisplaySequence;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class BankOfficer extends Record
{
    use HasDisplaySequence;

    /** Display sequences run within this column's record. */
    public const DISPLAY_SEQUENCE_SCOPE = 'bank_id';

    public function person(): BelongsTo
    {
        return $this->belongsTo(Person::class);
    }

    public function bank(): BelongsTo
    {
        return $this->belongsTo(Bank::class);
    }

    /** The person's contact that holds this officer's numbers and email. */
    public function contact(): BelongsTo
    {
        return $this->belongsTo(PersonContact::class, 'person_contact_id');
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(BankBranch::class, 'bank_branch_id');
    }
}
