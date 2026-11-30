<?php

namespace Database\Factories;

use App\Models\BankStatement;
use App\Models\PersonBankAccount;
use Illuminate\Database\Eloquent\Factories\Factory;

/** @extends Factory<BankStatement> */
class BankStatementFactory extends Factory
{
    protected $model = BankStatement::class;

    public function definition(): array
    {
        return [
            'person_bank_account_id' => PersonBankAccount::factory(),
            'period_from' => '2026-10-01',
            'period_to' => '2026-10-31',
            'categories' => [],
            'original_name' => 'statement.csv',
            'path' => 'bank-statements/missing.csv',
            'mime_type' => 'text/csv',
            'size' => 100,
            'sha256' => hash('sha256', fake()->uuid()),
        ];
    }
}
