<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One right given to or taken from a single user, on top of what their role allows. */
class UserPermissionOverride extends Model
{
    protected $guarded = ['id'];

    protected function casts(): array
    {
        return ['allowed' => 'boolean'];
    }

    public function permission(): BelongsTo
    {
        return $this->belongsTo(Permission::class);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
