<?php

namespace Database\Factories;

use App\Models\LedgerEntry;
use App\Models\LedgerVoucher;
use App\Models\Person;
use App\Models\PersonClassification;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<LedgerEntry>
 */
class LedgerEntryFactory extends Factory
{
    protected $model = LedgerEntry::class;

    /**
     * A cash entry posted to a business role, received by the role's person from a new sender.
     *
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        return [
            'entry_date' => '2026-12-01',
            'entry_type' => 'credit',
            'ledger_voucher_id' => fn (array $attributes): int => LedgerVoucher::factory()->create([
                'entry_date' => $attributes['entry_date'],
                'direction' => $attributes['entry_type'] === 'debit' ? 'received' : 'paid',
            ])->id,
            'sender_person_id' => Person::factory(),
            'person_classification_id' => PersonClassification::factory(),
            'receiver_person_id' => fn (array $attributes): int => PersonClassification::findOrFail($attributes['person_classification_id'])->association->person_id,
            'company_id' => fn (array $attributes): int => PersonClassification::findOrFail($attributes['person_classification_id'])->association->company_id,
            'payment_mode' => 'cash',
            'amount' => '1000.00',
        ];
    }

    /** Money the role's person sent to a new receiver, posted as a debit. */
    public function sent(): static
    {
        return $this->state(fn (): array => [
            'entry_type' => 'debit',
            'sender_person_id' => fn (array $attributes): int => PersonClassification::findOrFail($attributes['person_classification_id'])->association->person_id,
            'receiver_person_id' => Person::factory(),
        ]);
    }
}
