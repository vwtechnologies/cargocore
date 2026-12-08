<?php

namespace Database\Factories;

use App\Models\Company;
use App\Models\Godown;
use App\Models\Item;
use App\Models\StockMovement;
use Illuminate\Database\Eloquent\Factories\Factory;

/** @extends Factory<StockMovement> */
class StockMovementFactory extends Factory
{
    protected $model = StockMovement::class;

    /** @return array<string, mixed> */
    public function definition(): array
    {
        return [
            'movement_date' => '2026-12-01',
            'godown_id' => Godown::factory(),
            'company_id' => Company::factory(),
            'item_id' => Item::factory(),
            'direction' => 'in',
            'quantity' => '100.000',
        ];
    }
}
