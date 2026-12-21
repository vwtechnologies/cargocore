<?php

namespace App\Models;

use App\Models\Concerns\HasDisplaySequence;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CompanyOwner extends Record
{
    use HasDisplaySequence;

    /** Display sequences run within this column's record. */
    public const DISPLAY_SEQUENCE_SCOPE = 'company_id';

    protected $hidden = ['primary_guard', 'deleted_at'];

    protected function casts(): array
    {
        return [...parent::casts(), 'is_primary' => 'boolean'];
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function person(): BelongsTo
    {
        return $this->belongsTo(Person::class);
    }
}
