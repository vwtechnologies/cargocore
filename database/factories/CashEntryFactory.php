<?php

namespace Database\Factories;

use App\Models\CashAccount;
use App\Models\CashEntry;
use App\Models\ExpenseCategory;
use App\Modules\Ledgers\LedgerControls;
use Illuminate\Database\Eloquent\Factories\Factory;

/** @extends Factory<CashEntry> */
class CashEntryFactory extends Factory
{
    protected $model = CashEntry::class;

    /** @return array<string, mixed> */
    public function definition(): array
    {
        return [
            'entry_date' => LedgerControls::today()->format('Y-m-d'),
            'type' => CashEntry::OFFICE_EXPENSE,
            'cash_account_id' => CashAccount::factory(),
            'expense_category_id' => ExpenseCategory::factory(),
            'amount' => '100.00',
        ];
    }
}
