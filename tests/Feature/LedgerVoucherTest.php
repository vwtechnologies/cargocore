<?php

namespace Tests\Feature;

use App\Models\AuditEvent;
use App\Models\BankStatement;
use App\Models\BankStatementLine;
use App\Models\BusinessType;
use App\Models\CashAccount;
use App\Models\Company;
use App\Models\LedgerEntry;
use App\Models\LedgerVoucher;
use App\Models\Person;
use App\Models\PersonBankAccount;
use App\Models\PersonClassification;
use App\Models\PersonCompany;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\ErpTestCase;

class LedgerVoucherTest extends ErpTestCase
{
    private Person $party;

    private Person $owner;

    private Company $company;

    private PersonClassification $maal;

    private PersonClassification $carry;

    private PersonBankAccount $bank;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo('2026-12-08 12:00:00');
    }

    /** A party with goods (maal) and carriage (carry) accounts in a company, and the business's own bank account. */
    private function books(): void
    {
        $this->party = Person::factory()->create(['name' => 'Nasir']);
        $this->owner = Person::factory()->create(['name' => 'Our Business']);
        $this->company = Company::factory()->create(['name' => 'Zeta Freight']);
        $association = PersonCompany::factory()->create(['person_id' => $this->party->id, 'company_id' => $this->company->id]);
        $this->maal = PersonClassification::factory()->create(['person_company_id' => $association->id, 'business_type_id' => BusinessType::firstOrCreate(['name' => 'Maal'])->id, 'opening_balance' => '0.00']);
        $this->carry = PersonClassification::factory()->create(['person_company_id' => $association->id, 'business_type_id' => BusinessType::firstOrCreate(['name' => 'Carry'])->id, 'opening_balance' => '0.00']);
        $this->bank = PersonBankAccount::factory()->create(['person_id' => $this->owner->id, 'account_title' => 'Our Current', 'opening_balance' => '0.00', 'opening_balance_date' => '2026-10-01', 'is_our_account' => true]);
    }

    /**
     * A statement row on the business's bank account.
     */
    private function statementRow(string $date, ?string $credit, ?string $debit = null, string $description = 'Deposit', ?PersonBankAccount $account = null): BankStatementLine
    {
        $account ??= $this->bank;
        $statement = BankStatement::factory()->create(['person_bank_account_id' => $account->id, 'person_id' => $account->person_id, 'period_from' => '2026-10-01', 'period_to' => '2026-12-31']);

        return $statement->lines()->create(['line_number' => 1, 'transaction_date' => $date, 'description' => $description, 'credit' => $credit, 'debit' => $debit]);
    }

    /**
     * @param  array<string, mixed>  $overrides
     * @return array<string, mixed>
     */
    private function line(array $overrides = []): array
    {
        return [
            'party_person_id' => $this->party->id, 'person_classification_id' => $this->maal->id, 'person_bank_account_id' => $this->bank->id,
            'payment_mode' => 'bank', 'amount' => '200000', 'bank_comment' => null, 'party_comment' => null, ...$overrides,
        ];
    }

    /**
     * @param  list<array<string, mixed>>  $lines
     * @param  array<string, mixed>  $overrides
     * @return array<string, mixed>
     */
    private function voucher(array $lines, array $overrides = []): array
    {
        return ['entry_date' => '2026-12-07', 'direction' => 'received', 'combine_bank' => false, 'combine_party' => false, 'lines' => $lines, ...$overrides];
    }

    private function ledgerUrl(): string
    {
        return "/api/v1/ledgers/people/{$this->party->id}/companies/{$this->company->id}";
    }

    public function test_a_received_payment_is_debited_to_the_partys_khata_and_can_be_split_later_without_deleting_it(): void
    {
        $this->administrator();
        $this->books();

        $saved = $this->postJson('/api/v1/ledgers/vouchers', $this->voucher([$this->line(['bank_comment' => 'IBFT NASIR', 'party_comment' => 'Advance'])]))
            ->assertCreated()
            ->assertJsonPath('data.total', '200000.00')
            ->assertJsonPath('data.lines.0.party_name', 'Nasir')
            ->assertJsonPath('data.lines.0.role_name', 'Maal')
            ->assertJsonPath('data.lines.0.company_code', $this->company->code)
            ->assertJsonPath('data.lines.0.bank_comment', 'IBFT NASIR')
            ->assertJsonPath('data.lines.0.party_comment', 'Advance')
            ->json('data');
        $this->assertDatabaseHas('ledger_entries', ['sender_person_id' => $this->party->id, 'receiver_person_id' => $this->owner->id, 'entry_type' => 'debit', 'person_bank_account_id' => $this->bank->id]);
        $this->getJson($this->ledgerUrl())->assertOk()
            ->assertJsonPath('data.summary.total_credit', '200000.00')
            ->assertJsonPath('data.summary.closing_balance', '200000.00')
            ->assertJsonPath('data.entries.0.entry_type_label', 'Received')
            ->assertJsonPath('data.entries.0.voucher_id', $saved['id'])
            ->assertJsonPath('data.entries.0.bank_comment', 'IBFT NASIR')
            ->assertJsonPath('data.entries.0.description', 'Received by Our Business · Bank transfer · Our Current · '.$this->bank->account_number.' · Advance');

        $entryId = $saved['lines'][0]['id'];
        $this->getJson("/api/v1/ledgers/entries/{$entryId}/voucher")->assertOk()->assertJsonPath('data.id', $saved['id']);
        $this->putJson("/api/v1/ledgers/vouchers/{$saved['id']}", $this->voucher([
            $this->line(['id' => $entryId, 'amount' => '150000', 'bank_comment' => 'IBFT NASIR']),
            $this->line(['person_classification_id' => $this->carry->id, 'amount' => '50000', 'bank_comment' => 'IBFT NASIR']),
        ], ['combine_bank' => true, 'version' => $saved['version']]))
            ->assertOk()
            ->assertJsonCount(2, 'data.lines')
            ->assertJsonPath('data.lines.0.id', $entryId)
            ->assertJsonPath('data.lines.1.role_name', 'Carry')
            ->assertJsonPath('data.combine_bank', true);

        $this->assertSame(2, LedgerEntry::where('ledger_voucher_id', $saved['id'])->count());
        $this->getJson($this->ledgerUrl())->assertOk()->assertJsonPath('data.summary.total_credit', '200000.00');
        $this->getJson($this->ledgerUrl()."?role={$this->carry->id}")->assertOk()->assertJsonPath('data.summary.total_credit', '50000.00');
        $this->putJson("/api/v1/ledgers/vouchers/{$saved['id']}", $this->voucher([$this->line()], ['version' => $saved['version']]))->assertStatus(409);
        $this->assertSame(['create', 'update'], AuditEvent::where('entity', 'ledger-vouchers')->orderBy('id')->pluck('action')->all());

        $this->putJson("/api/v1/ledgers/vouchers/{$saved['id']}", $this->voucher([$this->line(['id' => $entryId])], ['version' => $saved['version'] + 1]))->assertOk()->assertJsonCount(1, 'data.lines');
        $this->assertSame(1, LedgerEntry::where('ledger_voucher_id', $saved['id'])->count());
        $this->assertSoftDeleted('ledger_entries', ['ledger_voucher_id' => $saved['id'], 'person_classification_id' => $this->carry->id]);
    }

    public function test_lines_are_checked_against_the_party_khatas_banks_and_combine_options(): void
    {
        $this->administrator();
        $this->books();
        $otherParty = Person::factory()->create();
        $partyOwnAccount = PersonBankAccount::factory()->create(['person_id' => $this->party->id]);
        $closedBank = PersonBankAccount::factory()->create(['status' => false]);
        $url = '/api/v1/ledgers/vouchers';

        $this->postJson($url, $this->voucher([$this->line(['person_classification_id' => PersonClassification::factory()->create()->id])]))->assertUnprocessable()->assertJsonValidationErrors('lines.0.person_classification_id');
        $this->postJson($url, $this->voucher([$this->line(['person_bank_account_id' => $partyOwnAccount->id])]))->assertUnprocessable()->assertJsonValidationErrors('lines.0.person_bank_account_id');
        $this->postJson($url, $this->voucher([$this->line(['person_bank_account_id' => $closedBank->id])]))->assertUnprocessable()->assertJsonValidationErrors('lines.0.person_bank_account_id');
        $this->postJson($url, $this->voucher([$this->line(['person_bank_account_id' => null])]))->assertUnprocessable()->assertJsonValidationErrors('lines.0.person_bank_account_id');
        $this->postJson($url, $this->voucher([$this->line(['amount' => '0'])]))->assertUnprocessable()->assertJsonValidationErrors('lines.0.amount');
        $this->postJson($url, $this->voucher([]))->assertUnprocessable()->assertJsonValidationErrors('lines');
        $this->postJson($url, $this->voucher([$this->line(), $this->line(['person_bank_account_id' => PersonBankAccount::factory()->create()->id])], ['combine_bank' => true]))
            ->assertUnprocessable()->assertJsonValidationErrors('lines.1.person_bank_account_id');
        $otherRole = PersonClassification::factory()->create(['person_company_id' => PersonCompany::factory()->create(['person_id' => $otherParty->id, 'company_id' => $this->company->id])->id]);
        $this->postJson($url, $this->voucher([$this->line(), $this->line(['party_person_id' => $otherParty->id, 'person_classification_id' => $otherRole->id])], ['combine_party' => true]))
            ->assertUnprocessable()->assertJsonValidationErrors('lines.1.party_person_id');
        $this->assertSame(0, LedgerEntry::count());

        $this->postJson($url, $this->voucher([$this->line(['person_bank_account_id' => null, 'payment_mode' => 'cash', 'cash_account_id' => CashAccount::factory()->create()->id])]))->assertCreated();
        $this->postJson($url, $this->voucher([$this->line(['person_bank_account_id' => null, 'party_bank_account_id' => $partyOwnAccount->id])], ['direction' => 'paid']))
            ->assertCreated()->assertJsonPath('data.lines.0.party_bank_account_id', $partyOwnAccount->id);
        $this->assertDatabaseHas('ledger_entries', ['entry_type' => 'credit', 'receiver_person_id' => $this->party->id, 'sender_person_id' => null, 'party_bank_account_id' => $partyOwnAccount->id]);
    }

    public function test_a_line_through_a_bank_takes_the_matching_unassigned_statement_row(): void
    {
        $this->administrator();
        $this->books();
        $row = $this->statementRow('2026-12-07', '200000.00', description: 'IBFT FROM NASIR');
        $this->statementRow('2026-12-07', '200000.00', description: 'Another deposit');

        $this->getJson("/api/v1/bank-accounts/{$this->bank->id}/transactions?status=unassigned")->assertOk()->assertJsonCount(2, 'data')->assertJsonPath('meta.counts.unassigned', 2);
        $this->postJson('/api/v1/ledgers/vouchers', $this->voucher([
            $this->line(['amount' => '150000']),
            $this->line(['person_classification_id' => $this->carry->id, 'amount' => '50000']),
        ], ['combine_bank' => true]))->assertCreated()
            ->assertJsonPath('data.lines.0.bank_statement_line_id', $row->id)
            ->assertJsonPath('data.lines.1.bank_statement_line_id', $row->id)
            ->assertJsonPath('data.lines.0.bank_statement_line.unassigned', '0.00');

        $transactions = $this->getJson("/api/v1/bank-accounts/{$this->bank->id}/transactions")->assertOk()->json();
        $this->assertSame(['unassigned' => 1, 'partial' => 0, 'assigned' => 1], $transactions['meta']['counts']);
        $assigned = collect($transactions['data'])->firstWhere('id', $row->id);
        $this->assertSame('assigned', $assigned['status']);
        $this->assertSame(['Maal', 'Carry'], array_column($assigned['entries'], 'role_name'));

        $this->postJson('/api/v1/ledgers/vouchers', $this->voucher([$this->line(['amount' => '300000', 'bank_statement_line_id' => $row->id])]))
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.bank_statement_line_id');
        $this->postJson('/api/v1/ledgers/vouchers', $this->voucher([$this->line(['amount' => '100', 'bank_statement_line_id' => $row->id])], ['entry_date' => '2026-12-06']))
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.bank_statement_line_id');

        $this->getJson("/api/v1/bank-accounts/{$this->bank->id}/reconciliation?through=2026-12-07")->assertOk()
            ->assertJsonPath('data.statement_balance', '400000.00')
            ->assertJsonPath('data.ledger_balance', '200000.00')
            ->assertJsonPath('data.difference', '200000.00')
            ->assertJsonPath('data.unassigned_rows', 1)
            ->assertJsonPath('data.entries_not_on_statement', 0);
    }

    public function test_a_transfer_between_the_holders_own_accounts_posts_both_sides_to_their_khata_and_matches_both_statements(): void
    {
        $this->administrator();
        $this->books();
        $savings = PersonBankAccount::factory()->create(['person_id' => $this->owner->id, 'account_title' => 'Our Savings', 'opening_balance' => '0.00', 'opening_balance_date' => '2026-10-01', 'is_our_account' => true]);
        $ownKhata = PersonClassification::factory()->create([
            'person_company_id' => PersonCompany::factory()->create(['person_id' => $this->owner->id, 'company_id' => $this->company->id])->id,
            'business_type_id' => BusinessType::firstOrCreate(['name' => 'Maal'])->id, 'opening_balance' => '0.00',
        ]);
        $withdrawal = $this->statementRow('2026-12-07', null, '75000.00', 'TRF TO SAVINGS');
        $deposit = $this->statementRow('2026-12-07', '75000.00', description: 'TRF FROM CURRENT', account: $savings);
        $transfer = fn (array $overrides = []): array => [
            'party_person_id' => $this->owner->id, 'person_classification_id' => $ownKhata->id,
            'person_bank_account_id' => $this->bank->id, 'party_bank_account_id' => $savings->id,
            'payment_mode' => 'bank', 'amount' => '75000', 'bank_comment' => 'Sweep', ...$overrides,
        ];
        $url = '/api/v1/ledgers/vouchers';
        $ownLedger = "/api/v1/ledgers/people/{$this->owner->id}/companies/{$this->company->id}";

        $this->postJson($url, $this->voucher([$transfer(['party_bank_account_id' => $this->bank->id])], ['direction' => 'transfer']))
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.party_bank_account_id');
        $this->postJson($url, $this->voucher([$transfer(['party_bank_account_id' => PersonBankAccount::factory()->create(['person_id' => $this->party->id])->id])], ['direction' => 'transfer']))
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.party_bank_account_id');
        $this->postJson($url, $this->voucher([$transfer(['person_bank_account_id' => null])], ['direction' => 'transfer']))
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.person_bank_account_id');
        $this->postJson($url, $this->voucher([$transfer(['person_classification_id' => $this->maal->id])], ['direction' => 'transfer']))
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.person_classification_id');
        $this->postJson($url, $this->voucher([$transfer(['person_classification_id' => null])], ['direction' => 'transfer']))
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.person_classification_id');
        $this->postJson($url, $this->voucher([$transfer(['party_person_id' => $this->party->id, 'person_classification_id' => $this->maal->id])], ['direction' => 'transfer']))
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.person_bank_account_id');
        $this->assertSame(0, LedgerEntry::count());

        $saved = $this->postJson($url, $this->voucher([$transfer()], ['direction' => 'transfer', 'combine_party' => true]))
            ->assertCreated()
            ->assertJsonPath('data.direction', 'transfer')
            ->assertJsonPath('data.combine_party', false)
            ->assertJsonPath('data.total', '75000.00')
            ->assertJsonCount(1, 'data.lines')
            ->assertJsonPath('data.lines.0.party_name', 'Our Business')
            ->assertJsonPath('data.lines.0.person_classification_id', $ownKhata->id)
            ->assertJsonPath('data.lines.0.person_bank_account_id', $this->bank->id)
            ->assertJsonPath('data.lines.0.party_bank_account_id', $savings->id)
            ->assertJsonPath('data.lines.0.bank_statement_line_id', $withdrawal->id)
            ->assertJsonPath('data.lines.0.party_statement_line_id', $deposit->id)
            ->json('data');
        $paidOut = LedgerEntry::findOrFail($saved['lines'][0]['id']);
        $this->assertSame(['credit', $this->bank->id, $withdrawal->id, null], [$paidOut->entry_type, $paidOut->person_bank_account_id, $paidOut->bank_statement_line_id, $paidOut->transfer_entry_id]);
        $this->assertDatabaseHas('ledger_entries', [
            'ledger_voucher_id' => $saved['id'], 'transfer_entry_id' => $paidOut->id, 'entry_type' => 'debit', 'sender_person_id' => $this->owner->id, 'receiver_person_id' => $this->owner->id,
            'company_id' => $this->company->id, 'person_classification_id' => $ownKhata->id, 'person_bank_account_id' => $savings->id, 'bank_statement_line_id' => $deposit->id,
            'party_bank_account_id' => null, 'party_statement_line_id' => null,
        ]);

        $this->getJson($ownLedger)->assertOk()
            ->assertJsonPath('data.summary.entry_count', 2)
            ->assertJsonPath('data.summary.total_debit', '75000.00')
            ->assertJsonPath('data.summary.total_credit', '75000.00')
            ->assertJsonPath('data.summary.closing_balance', '0.00')
            ->assertJsonPath('data.entries.0.particulars', 'Paid out of Our Current')
            ->assertJsonPath('data.entries.1.particulars', 'Received into Our Savings');
        $this->getJson($this->ledgerUrl())->assertOk()->assertJsonPath('data.summary.entry_count', 0);

        foreach ([[$this->bank, $withdrawal, '-75000.00'], [$savings, $deposit, '75000.00']] as [$account, $row, $balance]) {
            $listed = collect($this->getJson("/api/v1/bank-accounts/{$account->id}/transactions")->assertOk()->json('data'))->firstWhere('id', $row->id);
            $this->assertSame('assigned', $listed['status']);
            $this->assertSame('Transfer · Our Business', $listed['entries'][0]['party_name']);
            $this->getJson("/api/v1/bank-accounts/{$account->id}/reconciliation?through=2026-12-07")->assertOk()
                ->assertJsonPath('data.ledger_balance', $balance)
                ->assertJsonPath('data.difference', '0.00');
        }

        $this->putJson("{$url}/{$saved['id']}", $this->voucher([$transfer(['id' => $saved['lines'][0]['id'] + 1])], ['direction' => 'transfer', 'version' => $saved['version']]))
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.id');
        $updated = $this->putJson("{$url}/{$saved['id']}", $this->voucher([$transfer(['id' => $saved['lines'][0]['id'], 'bank_comment' => 'Monthly sweep'])], ['direction' => 'transfer', 'version' => $saved['version']]))
            ->assertOk()->assertJsonPath('data.lines.0.bank_comment', 'Monthly sweep')->assertJsonPath('data.lines.0.party_statement_line_id', $deposit->id)
            ->json('data');
        $this->assertSame(2, LedgerEntry::where('ledger_voucher_id', $saved['id'])->count());
        $this->assertSame(2, LedgerEntry::where('bank_comment', 'Monthly sweep')->count());
        $audit = AuditEvent::where('entity', 'ledger-vouchers')->latest('id')->firstOrFail();
        $this->assertCount(1, $audit->changes['lines']['after']);
        $this->assertSame([$savings->id, $deposit->id, 'Monthly sweep'], [
            $audit->changes['lines']['after'][0]['party_bank_account_id'], $audit->changes['lines']['after'][0]['party_statement_line_id'], $audit->changes['lines']['after'][0]['bank_comment'],
        ]);

        $this->postJson("/api/v1/audit/{$audit->id}/revert")->assertCreated();
        $this->assertSame(2, LedgerEntry::where('ledger_voucher_id', $saved['id'])->where('bank_comment', 'Sweep')->count());
        $this->assertSame(1, LedgerEntry::where('transfer_entry_id', $paidOut->id)->count());

        $this->deleteJson("{$url}/{$saved['id']}", ['version' => $updated['version'] + 1])->assertNoContent();
        $this->assertSame(0, LedgerEntry::count());
        $listed = collect($this->getJson("/api/v1/bank-accounts/{$savings->id}/transactions")->assertOk()->json('data'))->firstWhere('id', $deposit->id);
        $this->assertSame('unassigned', $listed['status']);
    }

    public function test_backdated_and_closed_dates_take_only_money_that_matches_the_bank_statement(): void
    {
        $this->administrator();
        $this->books();
        $this->statementRow('2026-11-20', '75000.00');

        $this->postJson('/api/v1/ledgers/vouchers', $this->voucher([$this->line(['amount' => '80000'])], ['entry_date' => '2026-11-20']))
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.amount');
        $this->postJson('/api/v1/ledgers/vouchers', $this->voucher([$this->line(['person_bank_account_id' => null, 'payment_mode' => 'cash', 'cash_account_id' => CashAccount::factory()->create()->id, 'amount' => '75000'])], ['entry_date' => '2026-11-20']))
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.amount');
        $saved = $this->postJson('/api/v1/ledgers/vouchers', $this->voucher([$this->line(['amount' => '75000'])], ['entry_date' => '2026-11-20']))
            ->assertCreated()->json('data');
        $this->assertNotNull($saved['lines'][0]['bank_statement_line_id']);
        $this->postJson('/api/v1/ledgers/vouchers', $this->voucher([$this->line(['amount' => '75000'])], ['entry_date' => '2026-11-20']))->assertUnprocessable();

        $this->putJson('/api/v1/ledgers/controls', ['closed_through' => '2026-12-06', 'backdate_days' => 3, 'version' => 0])->assertOk()
            ->assertJsonPath('data.open_from', '2026-12-07');
        $this->putJson('/api/v1/ledgers/controls', ['closed_through' => '2026-12-09', 'backdate_days' => 3, 'version' => 1])->assertUnprocessable()->assertJsonValidationErrors('closed_through');
        $this->postJson('/api/v1/ledgers/vouchers', $this->voucher([$this->line(['person_bank_account_id' => null, 'payment_mode' => 'cash', 'cash_account_id' => CashAccount::factory()->create()->id])], ['entry_date' => '2026-12-06']))
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.amount');

        $this->putJson("/api/v1/ledgers/vouchers/{$saved['id']}", $this->voucher([
            $this->line(['id' => $saved['lines'][0]['id'], 'amount' => '50000']),
            $this->line(['person_classification_id' => $this->carry->id, 'amount' => '25000']),
        ], ['entry_date' => '2026-11-20', 'combine_bank' => true, 'version' => $saved['version']]))->assertOk()->assertJsonCount(2, 'data.lines');
        $this->putJson("/api/v1/ledgers/vouchers/{$saved['id']}", $this->voucher([$this->line(['amount' => '75000'])], ['entry_date' => '2026-12-07', 'version' => $saved['version'] + 1]))
            ->assertUnprocessable()->assertJsonValidationErrors('entry_date');
    }

    public function test_statement_import_links_entries_typed_in_before_it_and_deleting_it_unlinks_them(): void
    {
        Storage::fake('local');
        $this->administrator();
        $this->books();
        $saved = $this->postJson('/api/v1/ledgers/vouchers', $this->voucher([$this->line(['amount' => '1200.50', 'party_comment' => 'Kept as typed'])]))->assertCreated()->json('data');
        $this->getJson("/api/v1/bank-accounts/{$this->bank->id}/unmatched-entries")->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.flow', 'in');
        $line = fn (string $date, ?string $credit, string $description): array => ['transaction_date' => $date, 'value_date' => null, 'description' => $description, 'reference' => null, 'debit' => null, 'credit' => $credit, 'balance' => null];

        $statement = $this->post("/api/v1/bank-accounts/{$this->bank->id}/statements", [
            'person_id' => $this->owner->id, 'file' => UploadedFile::fake()->createWithContent('december.csv', "Date\n1"),
            'period_from' => '2026-12-01', 'period_to' => '2026-12-07', 'category' => 'is_our_account',
            'lines' => json_encode([$line('2026-12-07', '1200.50', 'IBFT NASIR'), $line('2026-12-07', '10.00', 'Profit')]),
        ], ['Accept' => 'application/json'])->assertCreated()->assertJsonPath('data.entries_linked', 1)->json('data');

        $entry = LedgerEntry::findOrFail($saved['lines'][0]['id']);
        $this->assertNotNull($entry->bank_statement_line_id);
        $this->assertSame('Kept as typed', $entry->notes);
        $this->getJson("/api/v1/bank-accounts/{$this->bank->id}/unmatched-entries")->assertOk()->assertJsonCount(0, 'data');

        $this->deleteJson("/api/v1/bank-accounts/{$this->bank->id}/statements/{$statement['id']}", ['version' => 1])->assertNoContent();
        $this->assertNull($entry->fresh()->bank_statement_line_id);
    }

    public function test_editing_and_deleting_an_entry_need_their_own_ledger_rights_and_deleting_frees_the_statement_row(): void
    {
        $this->administrator();
        $this->books();
        $row = $this->statementRow('2026-12-07', '200000');
        $saved = $this->postJson('/api/v1/ledgers/vouchers', $this->voucher([$this->line(['bank_statement_line_id' => $row->id])]))->assertCreated()->json('data');
        $edit = $this->voucher([$this->line(['id' => $saved['lines'][0]['id'], 'bank_statement_line_id' => $row->id, 'party_comment' => 'Edited'])], ['version' => $saved['version']]);

        $clerk = $this->operator(['people.view', 'ledgers.view', 'ledgers.create'], 'Clerk');
        $this->actingAs($clerk)->putJson("/api/v1/ledgers/vouchers/{$saved['id']}", $edit)->assertForbidden();
        $this->actingAs($clerk)->deleteJson("/api/v1/ledgers/vouchers/{$saved['id']}", ['version' => $saved['version']])->assertForbidden();

        $editor = $this->operator(['people.view', 'ledgers.view', 'ledgers.update', 'ledgers.delete'], 'Editor');
        $this->actingAs($editor)->putJson("/api/v1/ledgers/vouchers/{$saved['id']}", $edit)->assertOk();
        $this->actingAs($editor)->deleteJson("/api/v1/ledgers/vouchers/{$saved['id']}", ['version' => $saved['version']])->assertConflict();
        $this->actingAs($editor)->deleteJson("/api/v1/ledgers/vouchers/{$saved['id']}", ['version' => $saved['version'] + 1])->assertNoContent();

        $this->assertSoftDeleted('ledger_vouchers', ['id' => $saved['id']]);
        $this->assertSoftDeleted('ledger_entries', ['id' => $saved['lines'][0]['id']]);
        $this->assertSame(1, AuditEvent::where(['action' => 'delete', 'entity' => 'ledger-vouchers', 'record_id' => $saved['id']])->count());
        $this->actingAs($editor)->postJson('/api/v1/ledgers/vouchers', $this->voucher([$this->line(['bank_statement_line_id' => $row->id])]))->assertForbidden();
        $this->actingAs($this->operator(['people.view', 'ledgers.create', 'bank-statements.view'], 'Reuser'))
            ->postJson('/api/v1/ledgers/vouchers', $this->voucher([$this->line(['bank_statement_line_id' => $row->id])]))->assertCreated();
    }

    public function test_an_entry_on_a_closed_date_cannot_be_deleted(): void
    {
        $this->administrator();
        $this->books();
        $saved = $this->postJson('/api/v1/ledgers/vouchers', $this->voucher([$this->line(['person_bank_account_id' => null, 'payment_mode' => 'cash', 'cash_account_id' => CashAccount::factory()->create()->id])], ['entry_date' => '2026-12-06']))->assertCreated()->json('data');
        $this->travelTo('2026-12-20 12:00:00');

        $this->deleteJson("/api/v1/ledgers/vouchers/{$saved['id']}", ['version' => $saved['version']])->assertUnprocessable()->assertJsonValidationErrors('entry_date');
        $this->assertNotSoftDeleted('ledger_vouchers', ['id' => $saved['id']]);
    }

    public function test_entries_need_the_ledger_permission_and_the_closing_date_needs_the_statement_permission(): void
    {
        $this->seed();
        $this->books();
        $row = $this->statementRow('2026-12-07', '200000.00');
        $payload = $this->voucher([$this->line(['bank_statement_line_id' => $row->id])]);

        $this->actingAs($this->operator(['people.view']))->postJson('/api/v1/ledgers/vouchers', $payload)->assertForbidden();
        $clerk = $this->operator(['people.view', 'ledgers.create'], 'Ledger clerk');
        $this->actingAs($clerk)->postJson('/api/v1/ledgers/vouchers', $payload)->assertForbidden();
        $this->actingAs($clerk)->postJson('/api/v1/ledgers/vouchers', $this->voucher([$this->line()]))->assertCreated()
            ->assertJsonPath('data.lines.0.bank_statement_line_id', $row->id)
            ->assertJsonPath('data.lines.0.bank_statement_line', null);
        $this->actingAs($clerk)->getJson('/api/v1/ledgers/bank-accounts')->assertOk()->assertJsonFragment(['label' => 'Our Current · '.$this->bank->account_number.' · '.$this->bank->branch->bank->name]);
        $this->actingAs($clerk)->putJson('/api/v1/ledgers/controls', ['closed_through' => '2026-12-01', 'backdate_days' => 3, 'version' => 0])->assertForbidden();
        $this->actingAs($this->operator(['bank-statements.create'], 'Accountant'))->putJson('/api/v1/ledgers/controls', ['closed_through' => '2026-12-01', 'backdate_days' => 4, 'version' => 0])
            ->assertOk()->assertJsonPath('data.closed_through', '2026-12-01')->assertJsonPath('data.backdate_days', 4);
        $this->assertSame(1, LedgerVoucher::count());
    }
}
