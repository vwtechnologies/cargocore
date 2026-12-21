<?php

namespace App\Models\Concerns;

use App\Modules\Shared\DisplayOrder;

/** Gives every new record a display sequence after the last one in its list, however it is created. */
trait HasDisplaySequence
{
    protected static function bootHasDisplaySequence(): void
    {
        static::creating(function (self $record): void {
            if ((int) $record->display_sequence < 1) {
                $scope = DisplayOrder::scope(static::class);
                $record->display_sequence = DisplayOrder::next(static::class, $scope ? $record->getAttribute($scope) : null);
            }
        });
    }

    /** Lists show records by display sequence, then by id for records sharing a number. */
    public function scopeInDisplayOrder($query): void
    {
        $query->orderBy($this->qualifyColumn('display_sequence'))->orderBy($this->qualifyColumn('id'));
    }
}
