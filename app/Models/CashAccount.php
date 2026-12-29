<?php

namespace App\Models;

use App\Models\Concerns\HasDisplaySequence;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A place cash is kept, such as "Pindi Cash": one company's cash in one currency. Its Cash in Hand is the cash in
 * the office plus the amanat people still hold from it.
 */
class CashAccount extends Record
{
    use HasDisplaySequence;

    public const CURRENCIES = ['PKR', 'USD', 'AED', 'EUR', 'GBP', 'CNY'];

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function city(): BelongsTo
    {
        return $this->belongsTo(City::class);
    }
}
