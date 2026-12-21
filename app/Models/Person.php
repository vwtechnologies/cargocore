<?php

namespace App\Models;

use App\Models\Concerns\HasDisplaySequence;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class Person extends Record
{
    use HasDisplaySequence;

    protected $table = 'people';

    protected function casts(): array
    {
        return array_merge(parent::casts(), ['date_of_birth' => 'date:Y-m-d', 'joining_date' => 'date:Y-m-d', 'is_employee' => 'boolean']);
    }

    public function city(): BelongsTo
    {
        return $this->belongsTo(City::class);
    }

    public function contacts(): HasMany
    {
        return $this->hasMany(PersonContact::class);
    }

    public function markaAssignments(): HasMany
    {
        return $this->hasMany(PersonMarka::class);
    }

    public function accounts(): HasMany
    {
        return $this->hasMany(PersonBankAccount::class);
    }

    public function associations(): HasMany
    {
        return $this->hasMany(PersonCompany::class);
    }

    public function documents(): HasMany
    {
        return $this->hasMany(Document::class);
    }

    public function employeeProfile(): HasOne
    {
        return $this->hasOne(EmployeeProfile::class);
    }

    /** The banks and branches where this person is listed as an officer. */
    public function bankOfficers(): HasMany
    {
        return $this->hasMany(BankOfficer::class);
    }

    public function user(): HasOne
    {
        return $this->hasOne(User::class);
    }

    /** Existing parties this person is linked to, shown after the person's name. */
    public function linkedPeople(): BelongsToMany
    {
        return $this->belongsToMany(Person::class, 'person_links', 'person_id', 'linked_person_id')->withTimestamps()->orderBy('people.name')->orderBy('people.id');
    }

    /** The person's name followed by the linked parties, such as "Nasir (Bilal, Ijaz)". */
    public function displayName(): string
    {
        $linked = $this->linkedPeople->pluck('name')->filter()->implode(', ');

        return $linked === '' ? (string) $this->name : $this->name.' ('.$linked.')';
    }
}
