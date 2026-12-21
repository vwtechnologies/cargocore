<?php

namespace App\Models;

use App\Models\Concerns\HasDisplaySequence;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Marka extends Record
{
    use HasDisplaySequence;

    public function personAssignments(): HasMany
    {
        return $this->hasMany(PersonMarka::class);
    }
}
