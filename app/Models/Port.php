<?php

namespace App\Models;

use App\Models\Concerns\HasDisplaySequence;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A port between two countries: goods come from `country_id` (From) to `other_country_id` (To), and the port is in a
 * city of the To country, with the godown closest to it. `transport_modes` lists how goods come through it (Land, Air
 * and/or Sea), so goods received at the port can say which way they came.
 */
class Port extends Record
{
    use HasDisplaySequence;

    public const TRANSPORT_MODES = ['Land', 'Air', 'Sea'];

    protected function casts(): array
    {
        return [...parent::casts(), 'transport_modes' => 'array'];
    }

    public function country(): BelongsTo
    {
        return $this->belongsTo(Country::class);
    }

    public function otherCountry(): BelongsTo
    {
        return $this->belongsTo(Country::class, 'other_country_id');
    }

    public function city(): BelongsTo
    {
        return $this->belongsTo(City::class);
    }

    public function godown(): BelongsTo
    {
        return $this->belongsTo(Godown::class);
    }
}
