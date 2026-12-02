<?php

namespace Tests\Feature;

use App\Models\BankStatement;
use App\Models\BusinessType;
use App\Models\Company;
use App\Models\EmployeeProfile;
use App\Models\EmployeeType;
use App\Models\Person;
use App\Models\PersonBankAccount;
use App\Models\PersonClassification;
use App\Models\PersonCompany;
use Tests\ErpTestCase;

class LedgerTest extends ErpTestCase
{
    /**
     * @param  list<array{0: string, 1: ?string, 2: ?string}>  $rows  date, debit, credit
     */
    private function statement(PersonClassification $role, PersonBankAccount $account, string $from, string $to, array $rows): BankStatement
    {
        $statement = BankStatement::factory()->create([
            'person_bank_account_id' => $account->id, 'person_id' => $account->person_id, 'person_classification_id' => $role->id,
            'period_from' => $from, 'period_to' => $to, 'line_count' => count($rows),
        ]);
        foreach ($rows as $index => [$date, $debit, $credit]) {
            $statement->lines()->create(['line_number' => $index + 1, 'transaction_date' => $date, 'description' => "Row {$date}", 'debit' => $debit, 'credit' => $credit]);
        }

        return $statement;
    }

    /**
     * @return array{person: Person, account: PersonBankAccount, carry: PersonClassification, vendor: PersonClassification, company: Company}
     */
    private function ledger(): array
    {
        $person = Person::factory()->create(['name' => 'Nasir']);
        $account = PersonBankAccount::factory()->create(['person_id' => $person->id, 'account_title' => 'Nasir Current']);
        $company = Company::factory()->create(['name' => 'Zeta Freight']);
        $association = PersonCompany::factory()->create(['person_id' => $person->id, 'company_id' => $company->id]);
        $carry = PersonClassification::factory()->create(['person_company_id' => $association->id, 'business_type_id' => BusinessType::firstOrCreate(['name' => 'Carry'])->id, 'opening_balance' => '1000.00']);
        $vendor = PersonClassification::factory()->create(['person_company_id' => $association->id, 'business_type_id' => BusinessType::firstOrCreate(['name' => 'Vendor'])->id, 'opening_balance' => '-200.00']);
        $this->statement($carry, $account, '2026-10-01', '2026-10-31', [['2026-10-05', null, '500.00'], ['2026-10-20', '300.25', null]]);
        $this->statement($vendor, $account, '2026-11-01', '2026-11-30', [['2026-10-10', '50.00', null]]);

        return compact('person', 'account', 'carry', 'vendor', 'company');
    }

    public function test_person_companies_list_the_business_roles_and_ledger_totals_in_each_company(): void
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
        $this->assertSame(3, $zeta['entry_count']);
        $this->assertSame('800.00', $zeta['opening_balance']);
        $this->assertSame('350.25', $zeta['total_debit']);
        $this->assertSame('500.00', $zeta['total_credit']);
        $this->assertSame('949.75', $zeta['closing_balance']);
        $this->assertSame('1199.75', $zeta['roles'][0]['closing_balance']);
    }

    public function test_company_ledger_lists_rows_oldest_first_with_a_running_balance(): void
    {
        $this->administrator();
        ['person' => $person, 'account' => $account, 'carry' => $carry, 'company' => $company] = $this->ledger();
        $removed = $this->statement($carry, $account, '2026-12-01', '2026-12-31', [['2026-12-02', null, '9999.00']]);
        $removed->delete();
        $other = PersonBankAccount::factory()->create();
        BankStatement::factory()->create(['person_bank_account_id' => $other->id, 'person_id' => $other->person_id, 'person_classification_id' => $carry->id])
            ->lines()->create(['line_number' => 1, 'transaction_date' => '2026-10-01', 'description' => 'Someone else', 'credit' => '7.00']);

        $response = $this->getJson("/api/v1/ledgers/people/{$person->id}/companies/{$company->id}")->assertOk();

        $entries = $response->json('data.entries');
        $this->assertSame(['2026-10-05', '2026-10-10', '2026-10-20'], array_column($entries, 'transaction_date'));
        $this->assertSame(['1300.00', '1250.00', '949.75'], array_column($entries, 'balance'));
        $this->assertSame(['Carry', 'Vendor', 'Carry'], array_column($entries, 'business_role_name'));
        $this->assertSame('Nasir Current', $entries[0]['bank_account_title']);
        $response->assertJsonPath('data.company.name', 'Zeta Freight')
            ->assertJsonPath('data.summary.closing_balance', '949.75')
            ->assertJsonPath('meta.total', 3);
    }

    public function test_company_ledger_can_be_narrowed_to_one_business_role(): void
    {
        $this->administrator();
        ['person' => $person, 'carry' => $carry, 'company' => $company] = $this->ledger();

        $response = $this->getJson("/api/v1/ledgers/people/{$person->id}/companies/{$company->id}?role={$carry->id}")->assertOk();

        $this->assertSame(['1500.00', '1199.75'], array_column($response->json('data.entries'), 'balance'));
        $response->assertJsonPath('data.summary.opening_balance', '1000.00')
            ->assertJsonPath('data.summary.closing_balance', '1199.75')
            ->assertJsonCount(1, 'data.summary.roles');
    }

    public function test_company_ledger_can_be_narrowed_to_one_account_category_without_the_opening_balance(): void
    {
        $this->administrator();
        ['person' => $person, 'account' => $account, 'carry' => $carry, 'company' => $company] = $this->ledger();
        BankStatement::query()->update(['category' => 'is_our_account']);
        $this->statement($carry, $account, '2026-12-01', '2026-12-31', [['2026-12-03', '40.00', null]])->update(['category' => 'is_cheque']);
        $url = "/api/v1/ledgers/people/{$person->id}/companies/{$company->id}";

        $all = $this->getJson($url)->assertOk();
        $this->assertSame(['is_our_account', 'is_our_account', 'is_our_account', 'is_cheque'], array_column($all->json('data.entries'), 'category'));
        $this->assertSame(['is_our_account', 'is_cheque'], array_column($all->json('data.summary.categories'), 'key'));
        $this->assertSame([3, 1], array_column($all->json('data.summary.categories'), 'entry_count'));
        $all->assertJsonPath('data.summary.opening_balance', '800.00')->assertJsonPath('data.summary.category', null);

        $cheque = $this->getJson("{$url}?category=is_cheque")->assertOk();
        $this->assertSame(['-40.00'], array_column($cheque->json('data.entries'), 'balance'));
        $cheque->assertJsonPath('data.summary.category', 'is_cheque')
            ->assertJsonPath('data.summary.opening_balance', '0.00')
            ->assertJsonPath('data.summary.total_debit', '40.00')
            ->assertJsonPath('data.summary.closing_balance', '-40.00')
            ->assertJsonCount(2, 'data.summary.categories')
            ->assertJsonPath('meta.total', 1);

        $this->getJson("{$url}?category=is_cheque&role={$carry->id}")->assertOk()->assertJsonPath('meta.total', 1);
        $this->getJson("{$url}?category=is_savings")->assertUnprocessable()->assertJsonValidationErrors('category');
    }

    public function test_ledger_rejects_roles_and_companies_the_person_does_not_have(): void
    {
        $this->administrator();
        ['person' => $person, 'company' => $company] = $this->ledger();
        $foreignRole = PersonClassification::factory()->create();

        $this->getJson("/api/v1/ledgers/people/{$person->id}/companies/{$company->id}?role={$foreignRole->id}")->assertUnprocessable()->assertJsonValidationErrors('role');
        $this->getJson("/api/v1/ledgers/people/{$person->id}/companies/".Company::factory()->create()->id)->assertNotFound();
    }

    public function test_ledgers_need_permission_to_view_bank_statements(): void
    {
        $this->seed();
        ['person' => $person, 'company' => $company] = $this->ledger();

        $this->actingAs($this->operator(['people.view', 'associations.view']))
            ->getJson("/api/v1/ledgers/people/{$person->id}")->assertForbidden();
        $this->actingAs($this->operator(['people.view', 'associations.view', 'bank-statements.view'], 'Ledger reader'))
            ->getJson("/api/v1/ledgers/people/{$person->id}/companies/{$company->id}")->assertOk();
    }
}
