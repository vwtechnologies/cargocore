<?php

namespace Tests\Feature;

use App\Models\AuditEvent;
use App\Models\Bank;
use App\Models\BankBranch;
use App\Models\BankStatement;
use App\Models\BankStatementLine;
use App\Models\BusinessType;
use App\Models\Cheque;
use App\Models\City;
use App\Models\Company;
use App\Models\Country;
use App\Models\LedgerEntry;
use App\Models\Person;
use App\Models\PersonBankAccount;
use App\Models\PersonClassification;
use App\Models\PersonCompany;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Testing\TestResponse;
use Tests\ErpTestCase;

class ChequeTest extends ErpTestCase
{
    private Person $party;

    private Person $owner;

    private Company $company;

    private PersonClassification $khata;

    private Country $country;

    private Bank $hbl;

    private Bank $ubl;

    private PersonBankAccount $partyAccount;

    private PersonBankAccount $ourHbl;

    private PersonBankAccount $ourUbl;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo('2026-12-18 12:00:00');
    }

    /** A party with a khata and a cheque account at HBL, and our own accounts at HBL and UBL. */
    private function books(): void
    {
        $this->party = Person::factory()->create(['name' => 'Nasir']);
        $this->owner = Person::factory()->create(['name' => 'Our Business']);
        $this->company = Company::factory()->create(['name' => 'Zeta Freight']);
        $association = PersonCompany::factory()->create(['person_id' => $this->party->id, 'company_id' => $this->company->id]);
        $this->khata = PersonClassification::factory()->create(['person_company_id' => $association->id, 'business_type_id' => BusinessType::firstOrCreate(['name' => 'Maal'])->id, 'opening_balance' => '0.00']);
        $this->country = Country::factory()->create();
        $this->hbl = Bank::factory()->create(['name' => 'HBL', 'country_id' => $this->country->id]);
        $this->ubl = Bank::factory()->create(['name' => 'UBL', 'country_id' => $this->country->id]);
        $city = City::factory()->create(['country_id' => $this->country->id]);
        $hblBranch = BankBranch::factory()->create(['bank_id' => $this->hbl->id, 'city_id' => $city->id]);
        $ublBranch = BankBranch::factory()->create(['bank_id' => $this->ubl->id, 'city_id' => $city->id]);
        $this->partyAccount = PersonBankAccount::factory()->create(['person_id' => $this->party->id, 'bank_branch_id' => $hblBranch->id, 'account_title' => 'Nasir Traders', 'account_number' => '0011223344', 'is_cheque' => true]);
        $ours = ['person_id' => $this->owner->id, 'opening_balance' => '0.00', 'opening_balance_date' => '2026-10-01', 'is_our_account' => true];
        $this->ourHbl = PersonBankAccount::factory()->create([...$ours, 'bank_branch_id' => $hblBranch->id, 'account_title' => 'Our HBL']);
        $this->ourUbl = PersonBankAccount::factory()->create([...$ours, 'bank_branch_id' => $ublBranch->id, 'account_title' => 'Our UBL']);
    }

    /**
     * @param  array<string, mixed>  $overrides
     * @return array<string, mixed>
     */
    private function input(array $overrides = []): array
    {
        return [
            'direction' => 'Received', 'country_id' => $this->country->id, 'bank_id' => $this->hbl->id, 'bank_branch_id' => $this->partyAccount->bank_branch_id,
            'person_bank_account_id' => $this->partyAccount->id, 'account_title' => 'Nasir Traders', 'account_number' => '0011223344', 'cheque_number' => '100200',
            'amount' => '50000', 'cheque_date' => '2026-12-18', 'crossing' => 'Crossed', 'party_person_id' => $this->party->id,
            'person_classification_id' => $this->khata->id, ...$overrides,
        ];
    }

    /**
     * @param  array<string, mixed>  $overrides
     * @return array<string, mixed>
     */
    private function enter(array $overrides = []): array
    {
        return $this->postJson('/api/v1/cheques', $this->input($overrides))->assertCreated()->json('data');
    }

    /**
     * @param  array<string, mixed>  $cheque
     * @param  array<string, mixed>  $input
     */
    private function step(array $cheque, string $action, array $input = []): TestResponse
    {
        return $this->postJson("/api/v1/cheques/{$cheque['id']}/actions/{$action}", ['version' => $cheque['version'], 'date' => '2026-12-18', ...$input]);
    }

    private function statementRow(PersonBankAccount $account, string $date, ?string $credit, ?string $debit = null): BankStatementLine
    {
        $statement = BankStatement::factory()->create(['person_bank_account_id' => $account->id, 'person_id' => $account->person_id, 'period_from' => '2026-10-01', 'period_to' => '2026-12-31']);

        return $statement->lines()->create(['line_number' => 1, 'transaction_date' => $date, 'description' => 'Cheque', 'credit' => $credit, 'debit' => $debit]);
    }

    private function ledgerUrl(?Person $person = null): string
    {
        return '/api/v1/ledgers/people/'.($person ?? $this->party)->id."/companies/{$this->company->id}";
    }

    /** Another party with a khata in the same company. */
    private function otherParty(string $name): PersonClassification
    {
        $association = PersonCompany::factory()->create(['person_id' => Person::factory()->create(['name' => $name])->id, 'company_id' => $this->company->id]);

        return PersonClassification::factory()->create(['person_company_id' => $association->id, 'business_type_id' => BusinessType::firstOrCreate(['name' => 'Maal'])->id, 'opening_balance' => '0.00']);
    }

    /**
     * @param  array<string, mixed>  $cheque
     * @param  list<array{0: PersonClassification, 1: string, 2?: string}>  $lines
     */
    private function split(array $cheque, array $lines): TestResponse
    {
        return $this->putJson("/api/v1/cheques/{$cheque['id']}/split", ['version' => $cheque['version'], 'lines' => array_map(fn (array $line): array => [
            'party_person_id' => $line[0]->association->person_id, 'person_classification_id' => $line[0]->id, 'amount' => $line[1], 'comment' => $line[2] ?? null,
        ], $lines)]);
    }

    public function test_received_and_issued_cheques_are_entered_and_edited_and_a_cheque_cannot_be_entered_twice(): void
    {
        $this->administrator();
        $this->books();

        $cheque = $this->enter();
        $this->assertStringStartsWith('CHQ-', $cheque['code']);
        $this->assertSame(['in_hand', 'In Hand', '2026-12-18', 'HBL', 'Nasir Traders · 0011223344 · HBL'], [$cheque['stage'], $cheque['stage_label'], substr($cheque['received_on'], 0, 10), $cheque['bank_name'], $cheque['cheque_account_label']]);
        $this->assertSame(['present', 'deposit', 'return', 'cancel'], $cheque['actions']);
        $this->assertSame('2027-06-18', $cheque['expires_on']);

        $this->postJson('/api/v1/cheques', $this->input())->assertUnprocessable()->assertJsonValidationErrors(['cheque_number' => "already entered ({$cheque['code']})"]);
        $this->postJson('/api/v1/cheques', $this->input(['cheque_number' => '100201', 'bank_id' => $this->ubl->id]))->assertUnprocessable()->assertJsonValidationErrors('bank_branch_id');
        $this->postJson('/api/v1/cheques', $this->input(['cheque_number' => '100201', 'person_classification_id' => PersonClassification::factory()->create()->id]))->assertUnprocessable()->assertJsonValidationErrors('person_classification_id');

        $this->putJson("/api/v1/cheques/{$cheque['id']}", $this->input(['cheque_date' => '2026-12-20', 'version' => $cheque['version']]))->assertOk()->assertJsonPath('data.version', $cheque['version'] + 1);
        $this->assertSame('2026-12-20', Cheque::find($cheque['id'])->cheque_date->format('Y-m-d'));

        $issuedInput = ['direction' => 'Issued', 'bank_branch_id' => $this->ourHbl->bank_branch_id, 'account_title' => 'Our HBL', 'account_number' => $this->ourHbl->account_number, 'cheque_number' => '900001'];
        $this->postJson('/api/v1/cheques', $this->input($issuedInput))->assertUnprocessable()->assertJsonValidationErrors('person_bank_account_id');
        $issued = $this->enter([...$issuedInput, 'person_bank_account_id' => $this->ourHbl->id, 'deposit_account_id' => $this->ourUbl->id]);
        $this->assertSame(['issued', null, ['present', 'stop', 'cancel']], [$issued['stage'], $issued['deposit_account_id'], $issued['actions']]);
        $this->getJson('/api/v1/cheques?view=issued')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $issued['id']);
        $this->getJson('/api/v1/cheques?context=management&per_page=25&sort=cheque_date&direction=desc')->assertOk()->assertJsonCount(2, 'data');
        $this->getJson('/api/v1/cheques?search=100200')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $cheque['id']);
        $this->getJson("/api/v1/cheques/khatas/{$this->party->id}")->assertOk()->assertExactJson(['data' => [['id' => $this->khata->id, 'name' => 'Maal · Zeta Freight']]]);
        $this->getJson("/api/v1/cheques/khatas/{$this->owner->id}")->assertOk()->assertExactJson(['data' => []]);
    }

    public function test_depositing_works_out_clearing_and_clearing_posts_once_to_the_khata_until_undone(): void
    {
        $this->administrator();
        $this->books();
        $cheque = $this->enter();
        $this->assertSame(['Online', 'Online'], [$cheque['clearing_type'], Cheque::find($cheque['id'])->clearing_type]);
        $this->getJson($this->ledgerUrl())->assertOk()->assertJsonPath('data.summary.total_credit', '0.00');

        $sameBank = $this->enter(['cheque_number' => '100300']);
        $this->step($sameBank, 'deposit', ['deposit_account_id' => $this->ourHbl->id])->assertOk()->assertJsonPath('data.clearing_type', 'Online')->assertJsonPath('data.expected_on', '2026-12-18');
        $this->step($cheque, 'deposit', ['deposit_account_id' => $this->partyAccount->id])->assertUnprocessable()->assertJsonValidationErrors('deposit_account_id');
        $deposited = $this->step($cheque, 'deposit', ['deposit_account_id' => $this->ourUbl->id])->assertOk()
            ->assertJsonPath('data.stage', 'deposited')->assertJsonPath('data.clearing_type', 'Clearing')->assertJsonPath('data.expected_on', '2026-12-21')
            ->assertJsonPath('data.actions', ['clear', 'bounce', 'undo'])->json('data');
        $this->step($cheque, 'clear')->assertStatus(409);
        $this->putJson("/api/v1/cheques/{$cheque['id']}", $this->input(['deposit_account_id' => $this->ourHbl->id, 'version' => $deposited['version']]))->assertUnprocessable()->assertJsonValidationErrors('deposit_account_id');
        $this->getJson($this->ledgerUrl())->assertOk()->assertJsonPath('data.summary.total_credit', '0.00');

        $row = $this->statementRow($this->ourUbl, '2026-12-21', '50000.00');
        $this->step($deposited, 'clear', ['date' => '2026-12-17'])->assertUnprocessable()->assertJsonValidationErrors('date');
        $cleared = $this->step($deposited, 'clear', ['date' => '2026-12-21', 'bank_statement_line_id' => $row->id])->assertOk()
            ->assertJsonPath('data.stage', 'cleared')->assertJsonPath('data.actions', ['undo'])->json('data');
        $entry = LedgerEntry::sole();
        $this->assertSame([$cleared['ledger_voucher_id'], 'debit', $this->khata->id, $this->ourUbl->id, $row->id, 'cheque', 'Cheque #100200 · HBL'], [$entry->ledger_voucher_id, $entry->entry_type, $entry->person_classification_id, $entry->person_bank_account_id, $entry->bank_statement_line_id, $entry->payment_mode, $entry->bank_comment]);
        $this->getJson($this->ledgerUrl())->assertOk()->assertJsonPath('data.summary.total_credit', '50000.00');

        $this->putJson("/api/v1/cheques/{$cheque['id']}", $this->input(['amount' => '40000', 'deposit_account_id' => $this->ourUbl->id, 'version' => $cheque['version'] + 2]))->assertUnprocessable()->assertJsonValidationErrors('amount');
        $edited = $this->putJson("/api/v1/cheques/{$cheque['id']}", $this->input(['description' => 'Rent', 'deposit_account_id' => $this->ourUbl->id, 'clearing_type' => 'Clearing', 'version' => $cheque['version'] + 2]))->assertOk()->json('data');
        $this->deleteJson("/api/v1/cheques/{$cheque['id']}", ['version' => $edited['version']])->assertUnprocessable();

        $this->step($edited, 'undo')->assertOk()->assertJsonPath('data.stage', 'deposited')->assertJsonPath('data.ledger_voucher_id', null);
        $this->assertSame(0, LedgerEntry::count());
        $this->getJson($this->ledgerUrl())->assertOk()->assertJsonPath('data.summary.total_credit', '0.00');
    }

    public function test_a_cheque_can_be_split_between_parties_and_clearing_posts_each_share_to_its_khata(): void
    {
        $this->administrator();
        $this->books();
        [$asif, $bilal, $danish] = [$this->otherParty('Asif'), $this->otherParty('Bilal'), $this->otherParty('Danish')];
        $cheque = $this->enter(['amount' => '500000', 'person_classification_id' => null]);
        $cheque = $this->step($cheque, 'deposit', ['deposit_account_id' => $this->ourUbl->id])->assertOk()->json('data');
        $this->step($cheque, 'clear', ['date' => '2026-12-21'])->assertUnprocessable()->assertJsonValidationErrors(['action' => 'split the cheque']);

        $this->split($cheque, [[$asif, '400000'], [$bilal, '200000']])->assertUnprocessable()->assertJsonValidationErrors(['lines' => 'more than the cheque']);
        $this->putJson("/api/v1/cheques/{$cheque['id']}/split", ['version' => $cheque['version'], 'lines' => [['party_person_id' => $this->party->id, 'person_classification_id' => $asif->id, 'amount' => '1000']]])
            ->assertUnprocessable()->assertJsonValidationErrors('lines.0.person_classification_id');
        $cheque = $this->split($cheque, [[$asif, '100000'], [$bilal, '100000']])->assertOk()
            ->assertJsonPath('data.split_total', '200000.00')->assertJsonPath('data.split_other_parties', 2)->assertJsonPath('data.split_lines.0.party_name', 'Asif')->json('data');
        $this->step($cheque, 'clear', ['date' => '2026-12-21'])->assertUnprocessable()->assertJsonValidationErrors(['action' => 'Finish the split']);

        $cheque = $this->split($cheque, [[$asif, '100000'], [$bilal, '100000', 'Freight'], [$danish, '200000'], [$this->khata, '100000']])->assertOk()
            ->assertJsonPath('data.split_other_parties', 3)->assertJsonPath('data.split_lines.3.khata_name', 'Maal · Zeta Freight')->json('data');
        $this->putJson("/api/v1/cheques/{$cheque['id']}", $this->input(['amount' => '400000', 'person_classification_id' => null, 'deposit_account_id' => $this->ourUbl->id, 'version' => $cheque['version']]))
            ->assertUnprocessable()->assertJsonValidationErrors(['amount' => 'Change the split first']);

        $row = $this->statementRow($this->ourUbl, '2026-12-21', '500000.00');
        $cleared = $this->step($cheque, 'clear', ['date' => '2026-12-21'])->assertOk()->assertJsonPath('data.stage', 'cleared')->json('data');
        $entries = LedgerEntry::orderBy('id')->get();
        $this->assertCount(4, $entries);
        $this->assertSame([$cleared['ledger_voucher_id']], $entries->pluck('ledger_voucher_id')->unique()->values()->all());
        $this->assertSame([$row->id], $entries->pluck('bank_statement_line_id')->unique()->values()->all());
        $this->assertSame([$asif->id, $bilal->id, $danish->id, $this->khata->id], $entries->pluck('person_classification_id')->all());
        $this->assertSame('Cheque #100200 · HBL · Freight', $entries[1]->bank_comment);
        $this->getJson($this->ledgerUrl($danish->association->person))->assertOk()->assertJsonPath('data.summary.total_credit', '200000.00');
        $this->getJson($this->ledgerUrl())->assertOk()->assertJsonPath('data.summary.total_credit', '100000.00');
        $this->split($cleared, [[$asif, '500000']])->assertUnprocessable()->assertJsonValidationErrors(['lines' => 'Undo the clearing']);

        $undone = $this->step($cleared, 'undo')->assertOk()->assertJsonPath('data.stage', 'deposited')->json('data');
        $this->assertSame(0, LedgerEntry::count());
        $this->split($undone, [])->assertOk()->assertJsonPath('data.split_lines', [])->assertJsonPath('data.split', null);
        $splitEdit = AuditEvent::where('entity', 'cheques')->latest('id')->firstOrFail();
        $this->getJson("/api/v1/audit/{$splitEdit->id}")->assertOk()->assertJsonPath('data.revert.available', false)
            ->assertJsonPath('data.revert.reason', 'This changed how the cheque is split between parties. Edit the split on the cheque instead.');
    }

    public function test_an_issued_cheque_is_paid_out_when_it_clears_and_a_bounced_cheque_can_be_deposited_again(): void
    {
        $this->administrator();
        $this->books();
        $issued = $this->enter(['direction' => 'Issued', 'bank_branch_id' => $this->ourHbl->bank_branch_id, 'person_bank_account_id' => $this->ourHbl->id, 'cheque_number' => '900001']);
        $presented = $this->step($issued, 'present')->assertOk()->assertJsonPath('data.stage', 'presented')->json('data');
        $this->step($presented, 'clear')->assertOk()->assertJsonPath('data.stage', 'cleared');
        $this->assertSame(['credit', $this->ourHbl->id], [LedgerEntry::sole()->entry_type, LedgerEntry::sole()->person_bank_account_id]);
        $this->getJson($this->ledgerUrl())->assertOk()->assertJsonPath('data.summary.total_debit', '50000.00');

        $received = $this->enter();
        $deposited = $this->step($received, 'deposit', ['deposit_account_id' => $this->ourUbl->id])->json('data');
        $bounced = $this->step($deposited, 'bounce', ['note' => 'Insufficient funds'])->assertOk()
            ->assertJsonPath('data.stage', 'bounced')->assertJsonPath('data.stage_note', 'Insufficient funds')->assertJsonPath('data.actions', ['present', 'deposit', 'return', 'cancel'])->json('data');
        $returned = $this->step($bounced, 'return')->assertOk()->assertJsonPath('data.stage', 'returned')->json('data');
        $bounced = $this->step($returned, 'undo')->assertOk()->assertJsonPath('data.stage', 'bounced')->json('data');
        $this->step($bounced, 'deposit', ['deposit_account_id' => $this->ourHbl->id])->assertOk()->assertJsonPath('data.stage', 'deposited')->assertJsonPath('data.clearing_type', 'Online');
        $this->step($bounced, 'teleport')->assertNotFound();
    }

    public function test_a_received_cheque_the_bank_refuses_stays_with_us_with_every_attempt_kept_until_it_is_accepted(): void
    {
        $this->administrator();
        $this->books();
        $cheque = $this->enter();
        $refused = ['deposit_account_id' => $this->ourUbl->id, 'result' => 'Refused'];
        $this->step($cheque, 'present')->assertUnprocessable()->assertJsonValidationErrors('result');
        $this->step($cheque, 'present', ['result' => 'Refused', 'reason' => 'No Funds'])->assertUnprocessable()->assertJsonValidationErrors('deposit_account_id');
        $this->step($cheque, 'present', [...$refused, 'deposit_account_id' => $this->partyAccount->id, 'reason' => 'No Funds'])->assertUnprocessable()->assertJsonValidationErrors('deposit_account_id');
        $this->step($cheque, 'present', $refused)->assertUnprocessable()->assertJsonValidationErrors('reason');
        $this->step($cheque, 'present', [...$refused, 'reason' => 'Bad weather'])->assertUnprocessable()->assertJsonValidationErrors('reason');
        $this->step($cheque, 'present', [...$refused, 'reason' => 'Other'])->assertUnprocessable()->assertJsonValidationErrors('note');
        $this->assertNull(Cheque::find($cheque['id'])->presentations);

        $first = $this->step($cheque, 'present', [...$refused, 'reason' => 'No Funds'])->assertOk()
            ->assertJsonPath('data.stage', 'in_hand')->assertJsonPath('data.deposit_account_id', null)->assertJsonPath('data.last_refusal', 'No Funds')
            ->assertJsonPath('data.actions', ['present', 'deposit', 'return', 'cancel', 'undo'])->json('data');
        $event = AuditEvent::where('entity', 'cheques')->latest('id')->firstOrFail();
        $this->getJson("/api/v1/audit/{$event->id}")->assertOk()->assertJsonPath('data.revert.available', false)
            ->assertJsonPath('data.revert.reason', 'This recorded the cheque being presented at the bank. Use Undo on the cheque instead.');
        $this->putJson("/api/v1/cheques/{$cheque['id']}", $this->input(['direction' => 'Issued', 'person_bank_account_id' => $this->ourHbl->id, 'version' => $first['version']]))
            ->assertUnprocessable()->assertJsonValidationErrors('direction');

        $second = $this->step($first, 'present', [...$refused, 'reason' => 'Other', 'note' => 'Date overwritten'])->assertOk()
            ->assertJsonPath('data.presentation_count', 2)->assertJsonPath('data.last_refusal', 'Other')->assertJsonPath('data.presentation_lines.1.note', 'Date overwritten')->json('data');
        $this->getJson('/api/v1/cheques?view=waiting')->assertOk()->assertJsonPath('data.0.presentation_count', 2)->assertJsonPath('data.0.last_refusal', 'Other');
        $undone = $this->step($second, 'undo')->assertOk()->assertJsonPath('data.stage', 'in_hand')->assertJsonPath('data.presentation_count', 1)->assertJsonPath('data.last_refusal', 'No Funds')->json('data');

        $deposited = $this->step($undone, 'present', ['deposit_account_id' => $this->ourUbl->id, 'result' => 'Deposited'])->assertOk()
            ->assertJsonPath('data.stage', 'deposited')->assertJsonPath('data.clearing_type', 'Clearing')->assertJsonPath('data.deposited_on', '2026-12-18')
            ->assertJsonPath('data.last_refusal', null)->assertJsonPath('data.presentation_lines.1.result', 'Deposited')->json('data');
        $this->assertStringContainsString('Our UBL', $deposited['presentation_lines'][1]['account_label']);
        $this->assertSame(0, LedgerEntry::count());

        $back = $this->step($deposited, 'undo')->assertOk()->assertJsonPath('data.stage', 'in_hand')->assertJsonPath('data.presentation_count', 1)->json('data');
        $returned = $this->step($back, 'return')->assertOk()->assertJsonPath('data.last_refusal', null)->json('data');
        $this->step($returned, 'undo')->assertOk()->assertJsonPath('data.stage', 'in_hand')->assertJsonPath('data.presentation_count', 1);
    }

    public function test_a_bounced_cheque_can_be_presented_again_and_a_refusal_waits_for_authorization(): void
    {
        $this->seed(DatabaseSeeder::class);
        $this->books();
        $cheque = Cheque::factory()->create(['bank_id' => $this->hbl->id, 'country_id' => $this->country->id, 'party_person_id' => $this->party->id, 'person_classification_id' => $this->khata->id, 'stage' => 'bounced', 'deposited_on' => '2026-12-17', 'deposit_account_id' => $this->ourUbl->id])->refresh();
        $payload = ['version' => $cheque->version, 'date' => '2026-12-18', 'deposit_account_id' => $this->ourUbl->id, 'result' => 'Refused', 'reason' => 'Signature Doesn\'t Match'];

        $this->actingAs($this->operator(['cheques.view']))->postJson("/api/v1/cheques/{$cheque->id}/actions/present", $payload)->assertForbidden();
        $id = $this->actingAs($this->operator(['cheques.view', 'cheques.update'], 'Cheque inputter', inputsAuthorized: false))
            ->postJson("/api/v1/cheques/{$cheque->id}/actions/present", $payload)->assertStatus(202)->json('pending_change.id');
        $this->assertNull($cheque->fresh()->presentations);
        $this->actingAs($this->admin(['cheques.view', 'cheques.update', 'cheques.authorize_others']))->postJson("/api/v1/pending-changes/$id/authorize")->assertOk();
        $this->assertSame(['bounced', 'Signature Doesn\'t Match'], [$cheque->fresh()->stage, $cheque->fresh()->presentations[0]['reason']]);
    }

    public function test_alerts_show_cheques_due_today_clearing_a_working_day_ahead_overdue_awaiting_clearing_and_expiring(): void
    {
        $this->administrator();
        $this->books();
        $hbl = ['bank_id' => $this->hbl->id, 'country_id' => $this->country->id];
        $mcb = ['bank_id' => Bank::factory()->create(['name' => 'MCB', 'country_id' => $this->country->id])->id, 'country_id' => $this->country->id];
        Cheque::factory()->create([...$hbl, 'cheque_date' => '2026-12-18']);
        Cheque::factory()->create([...$hbl, 'cheque_date' => '2026-12-21']);
        Cheque::factory()->create([...$mcb, 'cheque_date' => '2026-12-19']);
        Cheque::factory()->create([...$mcb, 'cheque_date' => '2026-12-21', 'clearing_type' => 'Online']);
        Cheque::factory()->create([...$mcb, 'cheque_date' => '2026-12-22']);
        Cheque::factory()->create([...$hbl, 'cheque_date' => '2026-12-10']);
        Cheque::factory()->create([...$hbl, 'cheque_date' => '2026-06-25']);
        Cheque::factory()->create([...$hbl, 'cheque_date' => '2026-12-10', 'stage' => 'deposited', 'deposited_on' => '2026-12-15', 'deposit_account_id' => $this->ourUbl->id]);
        Cheque::factory()->create([...$hbl, 'cheque_date' => '2026-12-10', 'stage' => 'deposited', 'deposited_on' => '2026-12-17']);
        Cheque::factory()->create([...$mcb, 'cheque_date' => '2026-12-19', 'direction' => 'Issued', 'stage' => 'issued']);
        Cheque::factory()->create([...$mcb, 'cheque_date' => '2026-12-19', 'status' => false]);

        $groups = $this->getJson('/api/v1/cheques/alerts')->assertOk()->assertJsonPath('data.total', 7)->json('data.groups');
        $this->assertSame(['due_today' => 1, 'clearing_tomorrow' => 2, 'overdue' => 2, 'awaiting_clearing' => 1, 'expiring' => 1, 'issued_due' => 1], array_map(fn (array $group): int => $group['count'], $groups));
        $this->getJson('/api/v1/dashboard')->assertOk()->assertJsonPath('cheque_alerts.total', 7);
        $clearing = $this->getJson('/api/v1/cheques?view=clearing_tomorrow')->assertOk()->json('data');
        $this->assertSame([['2026-12-19', 'Clearing', ['clearing_tomorrow']], ['2026-12-21', 'Clearing', ['clearing_tomorrow']]], collect($clearing)->sortBy('cheque_date')
            ->map(fn (array $cheque): array => [$cheque['cheque_date'], $cheque['clearing_type'], $cheque['alerts']])->values()->all());
        $overdue = $this->getJson('/api/v1/cheques?view=overdue')->assertOk()->assertJsonCount(2, 'data')->json('data');
        $this->assertSame([['overdue'], ['overdue', 'expiring']], collect($overdue)->sortBy('cheque_date', descending: true)->pluck('alerts')->values()->all());
        $this->getJson('/api/v1/cheques?view=nonsense')->assertUnprocessable();

        $this->travelTo('2026-12-21 09:00:00');
        $this->assertSame(['2026-12-22'], collect($this->getJson('/api/v1/cheques?view=clearing_tomorrow')->assertOk()->json('data'))->pluck('cheque_date')->all());
        $this->assertSame(['2026-12-21'], collect($this->getJson('/api/v1/cheques?view=due_today')->assertOk()->json('data'))->pluck('cheque_date')->sort()->unique()->values()->all());
    }

    public function test_a_cheque_in_hand_turns_online_and_back_as_our_accounts_at_its_bank_come_and_go(): void
    {
        $this->administrator();
        $this->books();
        $mcbBank = Bank::factory()->create(['name' => 'MCB', 'country_id' => $this->country->id]);
        $mcbBranch = BankBranch::factory()->create(['bank_id' => $mcbBank->id, 'city_id' => $this->ourHbl->branch->city_id]);
        $otherBranch = BankBranch::factory()->create(['bank_id' => $mcbBank->id, 'city_id' => $this->ourHbl->branch->city_id]);
        $cheque = Cheque::factory()->create(['bank_id' => $mcbBank->id, 'bank_branch_id' => $mcbBranch->id, 'country_id' => $this->country->id, 'cheque_date' => '2026-12-21']);
        $deposited = Cheque::factory()->create(['bank_id' => $mcbBank->id, 'country_id' => $this->country->id, 'cheque_date' => '2026-12-10', 'stage' => 'deposited', 'deposited_on' => '2026-12-10', 'deposit_account_id' => $this->ourUbl->id, 'clearing_type' => 'Clearing']);
        $state = fn (): array => [$this->getJson("/api/v1/cheques/{$cheque->id}")->assertOk()->json('data.clearing_type'), $this->getJson('/api/v1/cheques?view=clearing_tomorrow')->assertOk()->json('data.*.id')];
        $this->assertSame(['Clearing', [$cheque->id]], $state());

        PersonBankAccount::factory()->create(['person_id' => $this->party->id, 'bank_branch_id' => $mcbBranch->id, 'is_cheque' => true]);
        $this->assertSame(['Clearing', [$cheque->id]], $state(), 'A personal account at the bank does not count.');

        $ours = PersonBankAccount::factory()->create(['person_id' => $this->owner->id, 'bank_branch_id' => $otherBranch->id, 'is_our_account' => true]);
        $this->assertSame(['Online', []], $state(), 'Any branch of the bank counts.');
        $this->getJson("/api/v1/cheques/{$deposited->id}")->assertOk()->assertJsonPath('data.clearing_type', 'Clearing');

        $ours->update(['status' => false]);
        $this->assertSame(['Clearing', [$cheque->id]], $state());
        $ours->update(['status' => true]);
        $this->assertSame(['Online', []], $state());
        $ours->delete();
        $this->assertSame(['Clearing', [$cheque->id]], $state());
    }

    public function test_steps_need_cheque_and_ledger_rights_and_wait_for_authorization_like_any_save(): void
    {
        $this->seed(DatabaseSeeder::class);
        $this->books();
        $cheque = Cheque::factory()->create(['bank_id' => $this->hbl->id, 'country_id' => $this->country->id, 'party_person_id' => $this->party->id, 'person_classification_id' => $this->khata->id, 'stage' => 'deposited', 'deposited_on' => '2026-12-17', 'deposit_account_id' => $this->ourUbl->id])->refresh();
        $payload = ['version' => $cheque->version, 'date' => '2026-12-18'];

        $this->actingAs($this->operator(['cheques.view']))->postJson("/api/v1/cheques/{$cheque->id}/actions/bounce", $payload)->assertForbidden();
        $this->actingAs($this->operator(['cheques.view', 'cheques.update', 'people.view'], 'Cheque clerk'))->postJson("/api/v1/cheques/{$cheque->id}/actions/clear", $payload)->assertForbidden();
        $this->assertSame('deposited', $cheque->fresh()->stage);

        $authorizer = $this->admin(['cheques.view', 'cheques.update', 'cheques.authorize_others']);
        $inputter = $this->operator(['cheques.view', 'cheques.update'], 'Cheque inputter', inputsAuthorized: false);
        $id = $this->actingAs($inputter)->postJson("/api/v1/cheques/{$cheque->id}/actions/bounce", $payload)->assertStatus(202)->assertJsonPath('pending_change.module', 'cheques')->json('pending_change.id');
        $this->assertSame('deposited', $cheque->fresh()->stage);
        $this->actingAs($authorizer)->postJson("/api/v1/pending-changes/$id/authorize")->assertOk();
        $this->assertSame('bounced', $cheque->fresh()->stage);

        $split = ['version' => $cheque->fresh()->version, 'lines' => [['party_person_id' => $this->party->id, 'person_classification_id' => $this->khata->id, 'amount' => '100']]];
        $this->actingAs($this->operator(['cheques.view'], 'Cheque viewer'))->putJson("/api/v1/cheques/{$cheque->id}/split", $split)->assertForbidden();
        $id = $this->actingAs($inputter)->putJson("/api/v1/cheques/{$cheque->id}/split", $split)->assertStatus(202)->json('pending_change.id');
        $this->assertNull($cheque->fresh()->split);
        $this->actingAs($authorizer)->postJson("/api/v1/pending-changes/$id/authorize")->assertOk();
        $this->assertSame('100.00', $cheque->fresh()->split[0]['amount']);
    }

    public function test_plain_fields_can_be_reverted_but_steps_are_undone_on_the_cheque(): void
    {
        $this->administrator();
        $this->books();
        $cheque = $this->enter();
        $edited = $this->putJson("/api/v1/cheques/{$cheque['id']}", $this->input(['description' => 'Rent', 'version' => $cheque['version']]))->assertOk()->json('data');
        $edit = AuditEvent::where('entity', 'cheques')->where('action', 'update')->latest('id')->firstOrFail();
        $this->postJson("/api/v1/audit/{$edit->id}/revert", ['field' => 'description'])->assertCreated();
        $this->assertNull(Cheque::find($cheque['id'])->description);

        $this->step(['id' => $cheque['id'], 'version' => $edited['version'] + 1], 'deposit', ['deposit_account_id' => $this->ourUbl->id])->assertOk();
        $step = AuditEvent::where('entity', 'cheques')->latest('id')->firstOrFail();
        $this->assertSame(['in_hand', 'deposited'], [$step->changes['stage']['before'], $step->changes['stage']['after']]);
        $this->getJson("/api/v1/audit/{$step->id}")->assertOk()->assertJsonPath('data.revert.available', false)->assertJsonPath('data.revert.reason', 'This was a step on the cheque. Use Undo on the cheque instead.');
    }
}
