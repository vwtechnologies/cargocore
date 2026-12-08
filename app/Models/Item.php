<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\HasMany;

/** Something the business handles, with a code the system gives it, a name, a description and its sub-items. */
class Item extends Record
{
    public function subItems(): HasMany
    {
        return $this->hasMany(SubItem::class);
    }
}
