<?php

namespace Database\Factories;

use App\Models\City;
use App\Models\Godown;
use Illuminate\Database\Eloquent\Factories\Factory;

/** @extends Factory<Godown> */
class GodownFactory extends Factory
{
    protected $model = Godown::class;

    /** @return array<string, mixed> */
    public function definition(): array
    {
        return ['name' => fake()->city().' Godown', 'city_id' => City::factory(), 'address' => fake()->streetAddress()];
    }
}
