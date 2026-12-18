<?php

namespace Database\Factories;

use App\Models\Bank;
use App\Models\Cheque;
use App\Models\Country;
use App\Models\PersonClassification;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<Cheque>
 */
class ChequeFactory extends Factory
{
    protected $model = Cheque::class;

    /**
     * A crossed cheque received from the khata's person, still in hand.
     *
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        return [
            'direction' => 'Received',
            'bank_id' => Bank::factory(),
            'country_id' => fn (array $attributes): int => Bank::findOrFail($attributes['bank_id'])->country_id ?? Country::factory()->create()->id,
            'account_title' => fake()->name(),
            'account_number' => fake()->numerify('###########'),
            'cheque_number' => fake()->unique()->numerify('########'),
            'amount' => '5000.00',
            'cheque_date' => '2026-12-18',
            'crossing' => 'Crossed',
            'person_classification_id' => PersonClassification::factory(),
            'party_person_id' => fn (array $attributes): int => PersonClassification::findOrFail($attributes['person_classification_id'])->association->person_id,
            'stage' => 'in_hand',
        ];
    }
}
