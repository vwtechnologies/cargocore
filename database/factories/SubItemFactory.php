<?php

namespace Database\Factories;

use App\Models\Item;
use App\Models\SubItem;
use Illuminate\Database\Eloquent\Factories\Factory;

/** @extends Factory<SubItem> */
class SubItemFactory extends Factory
{
    protected $model = SubItem::class;

    /** @return array<string, mixed> */
    public function definition(): array
    {
        return ['item_id' => Item::factory(), 'name' => ucwords(fake()->words(2, true)), 'description' => fake()->sentence()];
    }
}
