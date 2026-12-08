<?php

namespace Tests\Feature;

use App\Models\BankStatement;
use App\Models\PersonBankAccount;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\ErpTestCase;

class AccountBalanceTest extends ErpTestCase
{
    /**
     * @param  list<array{0: string, 1: ?string, 2: ?string, 3: ?string}>  $rows  date, debit, credit, balance
     */
    private function statement(PersonBankAccount $account, string $from, string $to, array $rows, ?string $opening = null, ?string $closing = null): BankStatement
    {
        $statement = BankStatement::factory()->create([
            'person_bank_account_id' => $account->id, 'period_from' => $from, 'period_to' => $to,
            'line_count' => count($rows), 'opening_balance' => $opening, 'closing_balance' => $closing,
        ]);
        foreach ($rows as $index => [$date, $debit, $credit, $balance]) {
            $statement->lines()->create(['line_number' => $index + 1, 'transaction_date' => $date, 'description' => 'Row '.($index + 1), 'debit' => $debit, 'credit' => $credit, 'balance' => $balance]);
        }

        return $statement;
    }

    public function test_balance_adds_credits_and_subtracts_debits_from_the_opening_balance(): void
    {
        $this->administrator();
        $account = PersonBankAccount::factory()->create(['opening_balance' => '1000.00', 'opening_balance_date' => '2026-09-01']);
        $this->statement($account, '2026-09-01', '2026-09-30', [['2026-09-02', null, '500.50', '1500.50'], ['2026-09-20', '200.25', null, '1300.25']], '1000.00', '1300.25');
        $this->statement($account, '2026-10-01', '2026-10-31', [['2026-10-05', '0.25', null, '1300.00']], '1300.25', '1300.00');

        $this->getJson("/api/v1/bank-accounts/{$account->id}/balance")->assertOk()
            ->assertJsonPath('data.status', 'reconciled')
            ->assertJsonPath('data.opening', ['amount' => '1000.00', 'date' => '2026-09-01', 'source' => 'account'])
            ->assertJsonPath('data.total_credit', '500.50')
            ->assertJsonPath('data.total_debit', '200.50')
            ->assertJsonPath('data.calculated_balance', '1300.00')
            ->assertJsonPath('data.bank_balance', '1300.00')
            ->assertJsonPath('data.difference', '0.00')
            ->assertJsonPath('data.as_of', '2026-10-31')
            ->assertJsonPath('data.issues', []);

        $overview = collect($this->getJson('/api/v1/bank-statements/accounts')->assertOk()->json('data'))->keyBy('id');
        $this->assertSame('1300.00', $overview[$account->id]['balance']['calculated_balance']);
        $this->assertSame('reconciled', $overview[$account->id]['balance']['status']);
    }

    public function test_rows_before_the_opening_date_are_ignored_and_problems_are_reported(): void
    {
        $this->administrator();
        $account = PersonBankAccount::factory()->create(['opening_balance' => '100.00', 'opening_balance_date' => '2026-09-10']);
        $this->statement($account, '2026-09-01', '2026-09-30', [['2026-09-05', null, '999.00', '1099.00'], ['2026-09-15', null, '50.00', '1149.00'], ['2026-09-25', '10.00', null, '1144.00']], null, '1144.00');
        $this->statement($account, '2026-11-01', '2026-11-30', [['2026-11-03', null, '5.00', '160.00']], '155.00', '160.00');

        $balance = $this->getJson("/api/v1/bank-accounts/{$account->id}/balance")->assertOk()->json('data');
        $this->assertSame('145.00', $balance['calculated_balance']);
        $this->assertSame('160.00', $balance['bank_balance']);
        $this->assertSame('15.00', $balance['difference']);
        $this->assertSame('mismatch', $balance['status']);
        $this->assertSame(['gap', 'rows'], array_column($balance['issues'], 'type'));
        $this->assertSame('No statement from 01 Oct 2026 to 31 Oct 2026.', $balance['issues'][0]['message']);
        $this->assertSame(['line_number' => 3, 'expected' => '1139.00', 'actual' => '1144.00'], array_intersect_key($balance['issues'][1]['rows'][0], array_flip(['line_number', 'expected', 'actual'])));
    }

    public function test_without_an_account_opening_balance_the_first_statement_opening_is_used(): void
    {
        $this->administrator();
        $account = PersonBankAccount::factory()->create(['opening_balance' => null, 'opening_balance_date' => null]);
        $this->getJson("/api/v1/bank-accounts/{$account->id}/balance")->assertOk()->assertJsonPath('data.status', 'no-statements')->assertJsonPath('data.calculated_balance', null);

        $this->statement($account, '2026-10-01', '2026-10-31', [['2026-10-02', '20.00', null, null]]);
        $this->getJson("/api/v1/bank-accounts/{$account->id}/balance")->assertOk()->assertJsonPath('data.status', 'no-opening')->assertJsonPath('data.calculated_balance', null);

        $this->statement($account, '2026-09-01', '2026-09-30', [['2026-09-02', null, '80.00', '580.00']], '500.00', '580.00');
        $this->getJson("/api/v1/bank-accounts/{$account->id}/balance")->assertOk()
            ->assertJsonPath('data.opening', ['amount' => '500.00', 'date' => '2026-09-01', 'source' => 'statement'])
            ->assertJsonPath('data.calculated_balance', '560.00')
            ->assertJsonPath('data.bank_balance', null)
            ->assertJsonPath('data.status', 'unverified');
    }

    public function test_overlapping_periods_add_only_new_rows_and_newest_first_files_are_stored_in_date_order(): void
    {
        Storage::fake('local');
        $this->administrator();
        $account = PersonBankAccount::factory()->create(['opening_balance' => '0.00', 'opening_balance_date' => '2026-10-01', 'is_our_account' => true]);
        $owner = $this->statementOwner($account);
        $payload = fn (string $name, string $from, string $to, array $lines): array => [
            'file' => UploadedFile::fake()->createWithContent($name, "Date,Description\n".$name),
            'period_from' => $from, 'period_to' => $to, 'category' => 'is_our_account',
            'lines' => json_encode($lines),
        ] + $owner;
        $line = fn (string $date, ?string $debit, ?string $credit, string $balance): array => ['transaction_date' => $date, 'value_date' => null, 'description' => 'Row', 'reference' => null, 'debit' => $debit, 'credit' => $credit, 'balance' => $balance];

        $this->post("/api/v1/bank-accounts/{$account->id}/statements", $payload('october.csv', '2026-10-01', '2026-10-31', [
            $line('2026-10-20', '25.00', null, '75.00'),
            $line('2026-10-02', null, '100.00', '100.00'),
        ]), ['Accept' => 'application/json'])->assertCreated()
            ->assertJsonPath('data.opening_balance', '0.00')
            ->assertJsonPath('data.closing_balance', '75.00');

        $this->post("/api/v1/bank-accounts/{$account->id}/statements", $payload('late-october.csv', '2026-10-15', '2026-11-15', [
            $line('2026-10-20', '25.00', null, '75.00'),
            $line('2026-11-01', null, '1.00', '76.00'),
        ]), ['Accept' => 'application/json'])->assertCreated()
            ->assertJsonPath('data.line_count', 1)
            ->assertJsonPath('data.duplicate_count', 1)
            ->assertJsonPath('data.closing_balance', '76.00');
        $this->post("/api/v1/bank-accounts/{$account->id}/statements", $payload('again.csv', '2026-10-01', '2026-10-31', [$line('2026-10-20', '25.00', null, '75.00')]), ['Accept' => 'application/json'])
            ->assertUnprocessable()->assertJsonFragment(['message' => 'Every transaction in this statement is already imported for this bank account, so there is nothing new to add.']);

        $this->getJson("/api/v1/bank-accounts/{$account->id}/balance")->assertOk()
            ->assertJsonPath('data.calculated_balance', '76.00')
            ->assertJsonPath('data.issues', [])
            ->assertJsonPath('data.status', 'reconciled');

        $this->actingAs($this->operator(['person-accounts.view'], 'Accounts Only'));
        $this->getJson("/api/v1/bank-accounts/{$account->id}/balance")->assertForbidden();
    }
}
