<?php

namespace Database\Factories;

use App\Models\CashAccount;
use App\Models\Company;
use Illuminate\Database\Eloquent\Factories\Factory;

/** @extends Factory<CashAccount> */
class CashAccountFactory extends Factory
{
    protected $model = CashAccount::class;

    /** @return array<string, mixed> */
    public function definition(): array
    {
        return [
            'name' => fake()->unique()->city().' Cash',
            'company_id' => Company::factory(),
            'currency' => 'PKR',
            'opening_balance' => '0.00',
        ];
    }
}
