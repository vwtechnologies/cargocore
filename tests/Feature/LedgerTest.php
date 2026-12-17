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

    public function test_unassigned_bank_statement_rows_do_not_post_to_the_ledger(): void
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

    public function test_ledgers_need_people_and_ledger_access_but_not_bank_statements(): void
    {
        $this->seed();
        ['person' => $person, 'company' => $company] = $this->ledger();

        $this->actingAs($this->operator(['people.view', 'associations.view']))
            ->getJson("/api/v1/ledgers/people/{$person->id}")->assertForbidden();
        $this->actingAs($this->operator(['people.view', 'ledgers.view'], 'Ledger reader'))
            ->getJson("/api/v1/ledgers/people/{$person->id}/companies/{$company->id}")->assertOk();
    }

    public function test_entry_form_offers_the_receivers_active_bank_accounts_companies_and_business_roles(): void
    {
        $this->administrator();
        ['person' => $person, 'carry' => $carry] = $this->ledger();
        PersonBankAccount::factory()->create(['person_id' => $person->id, 'account_title' => 'Closed Account', 'status' => false]);
        $carry->update(['status' => false]);

        $data = $this->getJson("/api/v1/ledgers/entry-options/people/{$person->id}")->assertOk()->json('data');

        $this->assertSame(['cash', 'bank', 'cheque', 'card'], array_column($data['payment_modes'], 'key'));
        $this->assertSame(['Nasir Current'], array_column($data['bank_accounts'], 'account_title'));
        $this->assertSame(['Zeta Freight'], array_column($data['companies'], 'name'));
        $this->assertSame(['Vendor'], array_column($data['companies'][0]['roles'], 'name'));
        $account = PersonBankAccount::query()->where('account_title', 'Nasir Current')->with('branch')->firstOrFail();
        $this->assertSame($account->branch->name, $data['bank_accounts'][0]['branch_name']);
        $this->assertSame(Company::query()->where('name', 'Zeta Freight')->value('code'), $data['companies'][0]['code']);
    }

    public function test_ledger_rows_can_be_filtered_by_type_mode_and_dates_and_sorted(): void
    {
        $this->administrator();
        ['carry' => $carry, 'person' => $person, 'company' => $company] = $this->ledger();
        LedgerEntry::factory()->sent()->create(['person_classification_id' => $carry->id, 'entry_date' => '2026-11-01', 'amount' => '100.00']);
        LedgerEntry::factory()->create(['person_classification_id' => $carry->id, 'entry_date' => '2026-11-10', 'amount' => '40.00', 'payment_mode' => 'cheque']);
        LedgerEntry::factory()->sent()->create(['person_classification_id' => $carry->id, 'entry_date' => '2026-11-20', 'amount' => '60.00', 'payment_mode' => 'card']);
        LedgerEntry::factory()->create(['person_classification_id' => $carry->id, 'entry_date' => '2026-12-01', 'amount' => '10.00']);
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
