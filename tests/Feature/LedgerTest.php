<?php

namespace Tests\Feature;

use App\Models\BankStatement;
use App\Models\BusinessType;
use App\Models\Company;
use App\Models\EmployeeProfile;
use App\Models\EmployeeType;
use App\Models\LedgerEntry;
use App\Models\Person;
use App\Models\PersonBankAccount;
use App\Models\PersonClassification;
use App\Models\PersonCompany;
use Tests\ErpTestCase;

class LedgerTest extends ErpTestCase
{
    /**
     * A person with two business roles in one company, and a bank statement imported for one of them.
     *
     * @return array{person: Person, carry: PersonClassification, vendor: PersonClassification, company: Company}
     */
    private function ledger(): array
    {
        $person = Person::factory()->create(['name' => 'Nasir']);
        $account = PersonBankAccount::factory()->create(['person_id' => $person->id, 'account_title' => 'Nasir Current']);
        $company = Company::factory()->create(['name' => 'Zeta Freight']);
        $association = PersonCompany::factory()->create(['person_id' => $person->id, 'company_id' => $company->id]);
        $carry = PersonClassification::factory()->create(['person_company_id' => $association->id, 'business_type_id' => BusinessType::firstOrCreate(['name' => 'Carry'])->id, 'opening_balance' => '1000.00']);
        $vendor = PersonClassification::factory()->create(['person_company_id' => $association->id, 'business_type_id' => BusinessType::firstOrCreate(['name' => 'Vendor'])->id, 'opening_balance' => '-200.00']);
        BankStatement::factory()->create([
            'person_bank_account_id' => $account->id, 'person_id' => $person->id,
            'category' => 'is_cheque', 'period_from' => '2026-10-01', 'period_to' => '2026-10-31', 'line_count' => 1,
        ])->lines()->create(['line_number' => 1, 'transaction_date' => '2026-10-05', 'description' => 'Deposit', 'credit' => '500.00']);

        return compact('person', 'carry', 'vendor', 'company');
    }

    public function test_person_companies_list_the_business_roles_and_opening_balances_in_each_company(): void
    {
        $this->administrator();
        ['person' => $person] = $this->ledger();
        $alpha = Company::factory()->create(['name' => 'Alpha Cargo']);
        PersonCompany::factory()->create(['person_id' => $person->id, 'company_id' => $alpha->id]);
        PersonCompany::factory()->create(['person_id' => $person->id, 'company_id' => Company::factory()->create(['name' => 'Closed Traders', 'status' => false])->id]);
        $profile = EmployeeProfile::factory()->create(['person_id' => $person->id]);
        $profile->types()->attach(EmployeeType::factory()->create(['name' => 'Accountant'])->id);

        $data = $this->getJson("/api/v1/ledgers/people/{$person->id}")->assertOk()->json('data');

        $this->assertSame('Nasir', $data['person']['display_name']);
        $this->assertSame(['Accountant'], $data['person']['employee_types']);
        $this->assertSame(['Alpha Cargo', 'Zeta Freight'], array_column($data['companies'], 'name'));
        $this->assertSame([], $data['companies'][0]['roles']);
        $this->assertSame('0.00', $data['companies'][0]['closing_balance']);
        $zeta = $data['companies'][1];
        $this->assertSame(['Carry', 'Vendor'], array_column($zeta['roles'], 'name'));
        $this->assertSame('800.00', $zeta['opening_balance']);
        $this->assertSame('800.00', $zeta['closing_balance']);
        $this->assertSame('1000.00', $zeta['roles'][0]['closing_balance']);
    }

    public function test_imported_bank_statements_do_not_post_to_the_ledger(): void
    {
        $this->administrator();
        ['person' => $person, 'company' => $company] = $this->ledger();

        $response = $this->getJson("/api/v1/ledgers/people/{$person->id}/companies/{$company->id}")->assertOk();

        $response->assertJsonPath('data.entries', [])
            ->assertJsonPath('data.company.name', 'Zeta Freight')
            ->assertJsonPath('data.summary.entry_count', 0)
            ->assertJsonPath('data.summary.total_debit', '0.00')
            ->assertJsonPath('data.summary.total_credit', '0.00')
            ->assertJsonPath('data.summary.opening_balance', '800.00')
            ->assertJsonPath('data.summary.closing_balance', '800.00')
            ->assertJsonPath('meta.total', 0)
            ->assertJsonMissingPath('data.summary.categories');
        $this->assertSame([0, 0], array_column($response->json('data.summary.roles'), 'entry_count'));
    }

    public function test_company_ledger_can_be_narrowed_to_one_business_role(): void
    {
        $this->administrator();
        ['person' => $person, 'carry' => $carry, 'company' => $company] = $this->ledger();

        $this->getJson("/api/v1/ledgers/people/{$person->id}/companies/{$company->id}?role={$carry->id}")->assertOk()
            ->assertJsonPath('data.summary.opening_balance', '1000.00')
            ->assertJsonPath('data.summary.closing_balance', '1000.00')
            ->assertJsonCount(1, 'data.summary.roles');
    }

    public function test_ledger_rejects_roles_and_companies_the_person_does_not_have(): void
    {
        $this->administrator();
        ['person' => $person, 'company' => $company] = $this->ledger();
        $foreignRole = PersonClassification::factory()->create();

        $this->getJson("/api/v1/ledgers/people/{$person->id}/companies/{$company->id}?role={$foreignRole->id}")->assertUnprocessable()->assertJsonValidationErrors('role');
        $this->getJson("/api/v1/ledgers/people/{$person->id}/companies/".Company::factory()->create()->id)->assertNotFound();
    }

    public function test_ledgers_need_people_and_association_access_but_not_bank_statements(): void
    {
        $this->seed();
        ['person' => $person, 'company' => $company] = $this->ledger();

        $this->actingAs($this->operator(['people.view']))
            ->getJson("/api/v1/ledgers/people/{$person->id}")->assertForbidden();
        $this->actingAs($this->operator(['people.view', 'associations.view'], 'Ledger reader'))
            ->getJson("/api/v1/ledgers/people/{$person->id}/companies/{$company->id}")->assertOk();
    }

    /**
     * @return array<string, mixed>
     */
    private function entryPayload(Person $sender, Person $receiver, Company $company, PersonClassification $role, array $overrides = []): array
    {
        return [
            'entry_date' => '2026-12-05', 'sender_person_id' => $sender->id, 'receiver_person_id' => $receiver->id,
            'company_id' => $company->id, 'person_classification_id' => $role->id, 'payment_mode' => 'cash', 'amount' => '250.50', ...$overrides,
        ];
    }

    public function test_entry_form_offers_the_receivers_active_bank_accounts_companies_and_business_roles(): void
    {
        $this->administrator();
        ['person' => $person, 'carry' => $carry] = $this->ledger();
        PersonBankAccount::factory()->create(['person_id' => $person->id, 'account_title' => 'Closed Account', 'status' => false]);
        $carry->update(['status' => false]);

        $data = $this->getJson("/api/v1/ledgers/entry-options/people/{$person->id}")->assertOk()->json('data');

        $this->assertSame(['cash', 'cheque', 'card'], array_column($data['payment_modes'], 'key'));
        $this->assertSame(['Nasir Current'], array_column($data['bank_accounts'], 'account_title'));
        $this->assertSame(['Zeta Freight'], array_column($data['companies'], 'name'));
        $this->assertSame(['Vendor'], array_column($data['companies'][0]['roles'], 'name'));
    }

    public function test_entry_is_credited_to_the_receivers_business_role_with_a_running_balance(): void
    {
        $this->administrator();
        ['person' => $receiver, 'carry' => $carry, 'vendor' => $vendor, 'company' => $company] = $this->ledger();
        $sender = Person::factory()->create(['name' => 'Bilal']);
        $account = PersonBankAccount::where('person_id', $receiver->id)->firstOrFail();

        $this->postJson('/api/v1/ledgers/entries', $this->entryPayload($sender, $receiver, $company, $carry, ['payment_mode' => 'cheque', 'person_bank_account_id' => $account->id, 'notes' => 'Advance']))
            ->assertCreated()->assertJsonPath('data.credit', '250.50')->assertJsonPath('data.business_role_name', 'Carry')
            ->assertJsonPath('data.description', 'Received from Bilal · Cheque · Nasir Current · '.$account->account_number.' · Advance');
        $this->postJson('/api/v1/ledgers/entries', $this->entryPayload($sender, $receiver, $company, $vendor, ['entry_date' => '2026-12-06', 'amount' => '100']))->assertCreated();

        $response = $this->getJson("/api/v1/ledgers/people/{$receiver->id}/companies/{$company->id}")->assertOk()
            ->assertJsonPath('data.summary.entry_count', 2)
            ->assertJsonPath('data.summary.total_credit', '350.50')
            ->assertJsonPath('data.summary.closing_balance', '1150.50')
            ->assertJsonPath('meta.total', 2);
        $this->assertSame(['1050.50', '1150.50'], array_column($response->json('data.entries'), 'balance'));
        $this->getJson("/api/v1/ledgers/people/{$receiver->id}/companies/{$company->id}?role={$carry->id}")->assertOk()
            ->assertJsonPath('data.summary.closing_balance', '1250.50')
            ->assertJsonPath('data.entries.0.balance', '1250.50')
            ->assertJsonCount(1, 'data.entries');
        $this->assertDatabaseHas('ledger_entries', ['receiver_person_id' => $receiver->id, 'sender_person_id' => $sender->id, 'person_classification_id' => $carry->id, 'amount' => '250.50']);
    }

    public function test_entries_need_active_people_roles_and_accounts_and_a_bank_account_for_cheques_and_cards(): void
    {
        $this->administrator();
        ['person' => $receiver, 'carry' => $carry, 'company' => $company] = $this->ledger();
        $sender = Person::factory()->create();
        $closedAccount = PersonBankAccount::factory()->create(['person_id' => $receiver->id, 'status' => false]);
        $otherRole = PersonClassification::factory()->create();

        $this->postJson('/api/v1/ledgers/entries', $this->entryPayload($sender, $receiver, $company, $carry, ['payment_mode' => 'card']))->assertUnprocessable()->assertJsonValidationErrors('person_bank_account_id');
        $this->postJson('/api/v1/ledgers/entries', $this->entryPayload($sender, $receiver, $company, $carry, ['payment_mode' => 'card', 'person_bank_account_id' => $closedAccount->id]))->assertUnprocessable()->assertJsonValidationErrors('person_bank_account_id');
        $this->postJson('/api/v1/ledgers/entries', $this->entryPayload($sender, $receiver, $company, $carry, ['payment_mode' => 'credit card']))->assertUnprocessable()->assertJsonValidationErrors('payment_mode');
        $this->postJson('/api/v1/ledgers/entries', $this->entryPayload($receiver, $receiver, $company, $carry))->assertUnprocessable()->assertJsonValidationErrors('receiver_person_id');
        $this->postJson('/api/v1/ledgers/entries', $this->entryPayload($sender, $receiver, $company, $otherRole))->assertUnprocessable()->assertJsonValidationErrors('person_classification_id');
        $this->postJson('/api/v1/ledgers/entries', $this->entryPayload($sender, $receiver, $company, $carry, ['amount' => '0']))->assertUnprocessable()->assertJsonValidationErrors('amount');
        $sender->update(['status' => false]);
        $this->postJson('/api/v1/ledgers/entries', $this->entryPayload($sender, $receiver, $company, $carry))->assertUnprocessable()->assertJsonValidationErrors('sender_person_id');
        $this->assertSame(0, LedgerEntry::count());
    }

    public function test_adding_ledger_entries_needs_the_ledger_entries_permission(): void
    {
        $this->seed();
        ['person' => $receiver, 'carry' => $carry, 'company' => $company] = $this->ledger();
        $payload = $this->entryPayload(Person::factory()->create(), $receiver, $company, $carry);

        $this->actingAs($this->operator(['people.view', 'associations.view']))->postJson('/api/v1/ledgers/entries', $payload)->assertForbidden();
        $this->actingAs($this->operator(['people.view', 'associations.view', 'ledgers.create'], 'Ledger clerk'))->postJson('/api/v1/ledgers/entries', $payload)->assertCreated();
    }

    public function test_a_sent_entry_is_debited_to_the_senders_business_role(): void
    {
        $this->administrator();
        ['person' => $person, 'carry' => $carry, 'company' => $company] = $this->ledger();
        $payee = Person::factory()->create(['name' => 'Kamran']);
        $account = PersonBankAccount::where('person_id', $person->id)->firstOrFail();

        $this->postJson('/api/v1/ledgers/entries', $this->entryPayload($person, $payee, $company, $carry, ['entry_type' => 'debit', 'payment_mode' => 'cheque', 'person_bank_account_id' => $account->id, 'amount' => '300']))
            ->assertCreated()->assertJsonPath('data.entry_type', 'debit')->assertJsonPath('data.debit', '300.00')->assertJsonPath('data.credit', null)
            ->assertJsonPath('data.party_name', 'Kamran')
            ->assertJsonPath('data.description', 'Sent to Kamran · Cheque · Nasir Current · '.$account->account_number);
        $this->postJson('/api/v1/ledgers/entries', $this->entryPayload($person, $payee, $company, $carry, ['entry_type' => 'debit', 'payment_mode' => 'card', 'person_bank_account_id' => PersonBankAccount::factory()->create(['person_id' => $payee->id])->id]))
            ->assertUnprocessable()->assertJsonValidationErrors('person_bank_account_id');

        $this->getJson("/api/v1/ledgers/people/{$person->id}/companies/{$company->id}")->assertOk()
            ->assertJsonPath('data.summary.total_debit', '300.00')
            ->assertJsonPath('data.summary.closing_balance', '500.00')
            ->assertJsonPath('data.entries.0.balance', '500.00')
            ->assertJsonPath('data.summary.roles.0.closing_balance', '700.00');
        $this->assertDatabaseHas('ledger_entries', ['sender_person_id' => $person->id, 'receiver_person_id' => $payee->id, 'entry_type' => 'debit']);
    }

    public function test_ledger_rows_can_be_filtered_by_type_mode_and_dates_and_sorted(): void
    {
        $this->administrator();
        ['carry' => $carry, 'person' => $person, 'company' => $company] = $this->ledger();
        LedgerEntry::factory()->create(['person_classification_id' => $carry->id, 'entry_date' => '2026-11-01', 'amount' => '100.00']);
        LedgerEntry::factory()->sent()->create(['person_classification_id' => $carry->id, 'entry_date' => '2026-11-10', 'amount' => '40.00', 'payment_mode' => 'cheque']);
        LedgerEntry::factory()->create(['person_classification_id' => $carry->id, 'entry_date' => '2026-11-20', 'amount' => '60.00', 'payment_mode' => 'card']);
        LedgerEntry::factory()->sent()->create(['person_classification_id' => $carry->id, 'entry_date' => '2026-12-01', 'amount' => '10.00']);
        $url = "/api/v1/ledgers/people/{$person->id}/companies/{$company->id}?role={$carry->id}&";

        $this->getJson($url.'type=debit')->assertOk()
            ->assertJsonPath('data.summary.entry_count', 2)
            ->assertJsonPath('data.summary.total_debit', '50.00')
            ->assertJsonPath('data.summary.total_credit', '0.00')
            ->assertJsonPath('data.summary.filtered', true)
            ->assertJsonPath('data.entries.0.balance', '1060.00');
        $this->getJson($url.'mode=card')->assertOk()->assertJsonCount(1, 'data.entries')->assertJsonPath('data.entries.0.balance', '1120.00');
        $this->getJson($url.'from=2026-11-05&to=2026-11-30')->assertOk()
            ->assertJsonPath('data.summary.opening_balance', '1100.00')
            ->assertJsonPath('data.summary.closing_balance', '1120.00')
            ->assertJsonPath('data.summary.total_credit', '60.00')
            ->assertJsonCount(2, 'data.entries');
        $sorted = $this->getJson($url.'sort=balance&order=desc')->assertOk()->json('data.entries');
        $this->assertSame(['1120.00', '1110.00', '1100.00', '1060.00'], array_column($sorted, 'balance'));
        $this->assertSame(['2026-12-01', '2026-11-20', '2026-11-10', '2026-11-01'], array_column($this->getJson($url.'order=desc')->json('data.entries'), 'transaction_date'));
        $this->getJson($url.'from=2026-11-30&to=2026-11-01')->assertUnprocessable()->assertJsonValidationErrors('to');
        $this->getJson($url.'type=refund')->assertUnprocessable()->assertJsonValidationErrors('type');
    }
}
