<?php

namespace App\Models;

use App\Models\Concerns\HasDisplaySequence;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PersonMarka extends Record
{
    use HasDisplaySequence;

    /** Display sequences run within this column's record. */
    public const DISPLAY_SEQUENCE_SCOPE = 'person_id';

    protected $guarded = ['id', 'assignment_guard'];

    protected $hidden = ['assignment_guard', 'deleted_at'];

    public function person(): BelongsTo
    {
        return $this->belongsTo(Person::class);
    }

    public function marka(): BelongsTo
    {
        return $this->belongsTo(Marka::class);
    }
}
