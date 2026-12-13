<?php

namespace App\Models;

use Database\Factories\PendingChangeFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A save held for authorization. The request is kept (encrypted, since it can hold passwords) so it can be applied
 * exactly as the inputter sent it, and the summary keeps each field's value before and after for the authorizer.
 *
 * @property list<string> $modules
 * @property array<string, mixed> $payload
 * @property ?list<array{key: string, path: string, name: string, mime: ?string}> $files
 * @property list<array{action: string, entity: string, record_id: ?int, record_label: ?string, company_id: ?int, changes: array<string, array{before: mixed, after: mixed}>}> $summary
 */
class PendingChange extends Model
{
    /** @use HasFactory<PendingChangeFactory> */
    use HasFactory;

    public const PENDING = 'pending';

    public const AUTHORIZED = 'authorized';

    public const REJECTED = 'rejected';

    /** Couldn't be applied when authorized, because the record or the inputter's rights changed since. */
    public const STALE = 'stale';

    public const WITHDRAWN = 'withdrawn';

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return [
            'modules' => 'array', 'payload' => 'encrypted:array', 'files' => 'array', 'summary' => 'array',
            'record_id' => 'integer', 'decided_at' => 'datetime',
        ];
    }

    public function inputter(): BelongsTo
    {
        return $this->belongsTo(User::class, 'inputter_id');
    }

    public function authorizer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'authorizer_id');
    }
}
