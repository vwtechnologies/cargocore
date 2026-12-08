<?php

namespace Database\Factories;

use App\Models\LedgerVoucher;
use Illuminate\Database\Eloquent\Factories\Factory;

/** @extends Factory<LedgerVoucher> */
class LedgerVoucherFactory extends Factory
{
    protected $model = LedgerVoucher::class;

    /** @return array<string, mixed> */
    public function definition(): array
    {
        return ['entry_date' => '2026-12-01', 'direction' => 'paid'];
    }
}
