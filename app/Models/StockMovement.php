<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Stock that came into ("in") or went out of ("out") a godown for one company and item. */
class StockMovement extends Record
{
    public const DIRECTIONS = ['in' => 'Stock in', 'out' => 'Stock out'];

    protected function casts(): array
    {
        return [...parent::casts(), 'movement_date' => 'date:Y-m-d'];
    }

    public function godown(): BelongsTo
    {
        return $this->belongsTo(Godown::class);
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function subCompany(): BelongsTo
    {
        return $this->belongsTo(SubCompany::class);
    }

    public function item(): BelongsTo
    {
        return $this->belongsTo(Item::class);
    }

    public function subItem(): BelongsTo
    {
        return $this->belongsTo(SubItem::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }
}
