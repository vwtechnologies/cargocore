<?php

namespace App\Models;

use App\Models\Concerns\HasDisplaySequence;

class BusinessType extends Record
{
    use HasDisplaySequence;

    protected function casts(): array
    {
        return array_merge(parent::casts(), ['is_employee' => 'boolean']);
    }
}
