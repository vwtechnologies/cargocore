<?php

namespace App\Models;

use App\Models\Concerns\HasDisplaySequence;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class SubCompany extends Record
{
    use HasDisplaySequence;

    /** Display sequences run within this column's record. */
    public const DISPLAY_SEQUENCE_SCOPE = 'company_id';

    protected function casts(): array
    {
        return array_merge(parent::casts(), ['contact_numbers' => 'array', 'fax_numbers' => 'array', 'mobile_numbers' => 'array']);
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }
}
