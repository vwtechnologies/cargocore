<?php

namespace Database\Factories;

use App\Models\City;
use App\Models\Country;
use App\Models\Port;
use Illuminate\Database\Eloquent\Factories\Factory;

/** @extends Factory<Port> */
class PortFactory extends Factory
{
    protected $model = Port::class;

    /** @return array<string, mixed> */
    public function definition(): array
    {
        $city = City::factory()->create();

        return [
            'name' => $city->name.' Port',
            'country_id' => $city->country_id,
            'other_country_id' => Country::factory(),
            'city_id' => $city->id,
            'transport_modes' => ['Land'],
        ];
    }
}
