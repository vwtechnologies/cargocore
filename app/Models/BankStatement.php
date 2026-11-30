<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** One imported bank statement file and the period / account categories it covers. */
class BankStatement extends Record
{
    protected $hidden = ['path', 'sha256', 'deleted_at'];

    protected function casts(): array
    {
        return [
            ...parent::casts(),
            'period_from' => 'date:Y-m-d',
            'period_to' => 'date:Y-m-d',
            'categories' => 'array',
            'column_mapping' => 'array',
            'line_count' => 'integer',
            'size' => 'integer',
        ];
    }

    public function account(): BelongsTo
    {
        return $this->belongsTo(PersonBankAccount::class, 'person_bank_account_id');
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
