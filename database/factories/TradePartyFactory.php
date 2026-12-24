<?php

namespace Database\Factories;

use App\Models\Company;
use App\Models\TradeParty;
use Illuminate\Database\Eloquent\Factories\Factory;

/** @extends Factory<TradeParty> */
class TradePartyFactory extends Factory
{
    protected $model = TradeParty::class;

    /** @return array<string, mixed> */
    public function definition(): array
    {
        return ['company_id' => Company::factory(), 'party_types' => ['Exporter']];
    }
}
