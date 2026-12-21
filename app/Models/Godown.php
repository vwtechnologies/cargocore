<?php

namespace App\Models;

use App\Models\Concerns\HasDisplaySequence;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

/** A warehouse in a city, linked to the companies and sub-companies that use it. */
class Godown extends Record
{
    use HasDisplaySequence;

    public function city(): BelongsTo
    {
        return $this->belongsTo(City::class);
    }

    public function companies(): BelongsToMany
    {
        return $this->belongsToMany(Company::class)->withTimestamps()->orderBy('companies.name')->orderBy('companies.id');
    }

    public function subCompanies(): BelongsToMany
    {
        return $this->belongsToMany(SubCompany::class)->withTimestamps()->orderBy('sub_companies.name')->orderBy('sub_companies.id');
    }
}
