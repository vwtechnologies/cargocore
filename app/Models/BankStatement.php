<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** One imported bank statement file: its period, and the account category (type of money) it was imported under. */
class BankStatement extends Record
{
    protected $hidden = ['path', 'sha256', 'deleted_at'];

    protected function casts(): array
    {
        return [
            ...parent::casts(),
            'period_from' => 'date:Y-m-d',
            'period_to' => 'date:Y-m-d',
            'column_mapping' => 'array',
            'line_count' => 'integer',
            'size' => 'integer',
        ];
    }

    public function account(): BelongsTo
    {
        return $this->belongsTo(PersonBankAccount::class, 'person_bank_account_id');
    }

    public function person(): BelongsTo
    {
        return $this->belongsTo(Person::class);
    }

    /** The person's business role (company and role) the statement was imported for. */
    public function businessRole(): BelongsTo
    {
        return $this->belongsTo(PersonClassification::class, 'person_classification_id');
    }

    public function importer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'imported_by');
    }

    public function lines(): HasMany
    {
        return $this->hasMany(BankStatementLine::class)->orderBy('line_number');
    }
}
