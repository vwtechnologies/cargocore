<?php

namespace App\Models;

use App\Models\Concerns\HasDisplaySequence;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One variety of an item, with its own system-given code, name and description. */
class SubItem extends Record
{
    use HasDisplaySequence;

    /** Display sequences run within this column's record. */
    public const DISPLAY_SEQUENCE_SCOPE = 'item_id';

    public function item(): BelongsTo
    {
        return $this->belongsTo(Item::class);
    }
}
