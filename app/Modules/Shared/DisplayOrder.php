<?php

namespace App\Modules\Shared;

use App\Models\Record;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

/**
 * Display sequences: the position a user gives a record in its list. Ids never change; lists sort by this number.
 * A sequence runs within the record's parent (for example cities within a country) when the model names a
 * DISPLAY_SEQUENCE_SCOPE column, and across the whole table otherwise. Taking a number that is already used slots
 * the record in and moves the records from that number down by one, up to the first free number.
 */
class DisplayOrder
{
    public const MAXIMUM_ORDER = 2147483647;

    /** The column a model's sequence runs within, or null when one sequence covers the whole table. */
    public static function scope(string $model): ?string
    {
        return defined($model.'::DISPLAY_SEQUENCE_SCOPE') ? constant($model.'::DISPLAY_SEQUENCE_SCOPE') : null;
    }

    /** The number after the last one used in the scope, for a record added without a chosen position. */
    public static function next(string $model, mixed $scopeValue): int
    {
        self::lock();
        $next = (int) self::query($model, $scopeValue)->max('display_sequence') + 1;
        if ($next > self::MAXIMUM_ORDER) {
            DomainRules::fail('display_sequence', 'There is no free display sequence left.');
        }

        return $next;
    }

    /**
     * Frees the requested position for a record being created or saved and returns the number to store.
     * Without a request a new record goes last and an existing one keeps its number.
     *
     * @param  class-string<Record>  $model
     */
    public static function place(string $model, ?Record $record, mixed $scopeValue, ?int $requested): int
    {
        if ($requested === null) {
            return $record && (int) $record->display_sequence > 0 ? (int) $record->display_sequence : self::next($model, $scopeValue);
        }
        if ($requested < 1 || $requested > self::MAXIMUM_ORDER) {
            DomainRules::fail('display_sequence', 'Enter a display sequence of 1 or more.');
        }
        if ($record && ! $record->trashed() && (int) $record->display_sequence === $requested) {
            return $requested;
        }
        self::lock();
        $used = self::query($model, $scopeValue)
            ->when($record, fn (Builder $query) => $query->whereKeyNot($record->getKey()))
            ->where('display_sequence', '>=', $requested)
            ->orderBy('display_sequence')
            ->lockForUpdate()
            ->pluck('display_sequence');
        $lastTaken = $requested - 1;
        foreach ($used as $sequence) {
            if ((int) $sequence > $lastTaken + 1) {
                break;
            }
            $lastTaken = max($lastTaken, (int) $sequence);
        }
        if ($lastTaken >= $requested) {
            if ($lastTaken >= self::MAXIMUM_ORDER) {
                DomainRules::fail('display_sequence', 'The records after this position cannot move down any further.');
            }
            self::query($model, $scopeValue)
                ->when($record, fn (Builder $query) => $query->whereKeyNot($record->getKey()))
                ->whereBetween('display_sequence', [$requested, $lastTaken])
                ->update(['display_sequence' => DB::raw('display_sequence + 1'), 'version' => DB::raw('version + 1')]);
        }

        return $requested;
    }

    /** Serializes numbering so two saves can't pick the same free number at once. */
    private static function lock(): void
    {
        DB::table('record_locks')->where('name', 'display_order')->lockForUpdate()->first();
    }

    /** @param  class-string<Record>  $model */
    private static function query(string $model, mixed $scopeValue): Builder
    {
        $scope = self::scope($model);

        return $model::query()->when($scope, fn (Builder $query) => $query->where($scope, $scopeValue));
    }
}
