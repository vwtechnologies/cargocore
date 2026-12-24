<?php

namespace App\Models;

use App\Models\Concerns\HasDisplaySequence;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** One of our companies. A company with a parent company is that company's sub-company. */
class Company extends Record
{
    use HasDisplaySequence;

    public function contacts(): HasMany
    {
        return $this->hasMany(CompanyContact::class);
    }

    public function emails(): HasMany
    {
        return $this->hasMany(CompanyEmail::class);
    }

    public function addresses(): HasMany
    {
        return $this->hasMany(CompanyAddress::class);
    }

    public function owners(): HasMany
    {
        return $this->hasMany(CompanyOwner::class);
    }

    public function parentCompany(): BelongsTo
    {
        return $this->belongsTo(self::class, 'parent_company_id');
    }

    /** The companies under this one: its sub-companies, each a full company of its own. */
    public function childCompanies(): HasMany
    {
        return $this->hasMany(self::class, 'parent_company_id');
    }

    public function people(): HasMany
    {
        return $this->hasMany(PersonCompany::class);
    }
}
