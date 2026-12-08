<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One variety of an item, with its own system-given code, name and description. */
class SubItem extends Record
{
    public function item(): BelongsTo
    {
        return $this->belongsTo(Item::class);
    }
}
