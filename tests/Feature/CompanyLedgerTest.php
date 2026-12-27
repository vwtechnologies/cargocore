<?php

namespace Tests\Feature;

use App\Models\Company;
use App\Models\LedgerEntry;
use App\Models\Person;
use App\Models\PersonBankAccount;
use App\Models\PersonClassification;
use App\Models\PersonCompany;
use Tests\ErpTestCase;

class CompanyLedgerTest extends ErpTestCase
{
    /**
     * United Trade Express with Hooper as a group company, AB as a company linked to Hooper, and Hooper Sub as a
     * group company under Hooper.
     *
     * @return array{ute: Company, hooper: Company, ab: Company, sub: Company}
     */
    private function structure(): array
    {
        $ute = Company::factory()->create(['name' => 'United Trade Express']);
        $hooper = Company::factory()->create(['name' => 'Hooper Trading', 'parent_company_id' => $ute->id, 'parent_link' => Company::GROUP]);
        $ab = Company::factory()->create(['name' => 'AB Company', 'parent_company_id' => $hooper->id, 'parent_link' => Company::LINKED]);
        $sub = Company::factory()->create(['name' => 'Hooper Sub', 'parent_company_id' => $hooper->id, 'parent_link' => Company::GROUP]);

        return compact('ute', 'hooper', 'ab', 'sub');
    }

    /** A party's business role in the company, with an opening balance. */
    private function role(Company $company, string $opening = '0.00', ?Person $person = null): PersonClassification
    {
        $association = PersonCompany::factory()->create(['person_id' => ($person ?? Person::factory()->create())->id, 'company_id' => $company->id]);

        return PersonClassification::factory()->create(['person_company_id' => $association->id, 'opening_balance' => $opening]);
    }

    /** Money the company received from (debit) or paid to (credit) the party. */
    private function entry(PersonClassification $role, string $type, string $amount, string $date = '2026-12-01'): LedgerEntry
    {
        $person = $role->association->person_id;
        $other = Person::factory()->create()->id;

        return LedgerEntry::factory()->create([
            'person_classification_id' => $role->id, 'entry_type' => $type, 'amount' => $amount, 'entry_date' => $date,
            'sender_person_id' => $type === 'debit' ? $person : $other, 'receiver_person_id' => $type === 'debit' ? $other : $person,
        ]);
    }

    /**
     * @param  list<array<string, mixed>>  $rows
     * @return array<string, array<string, mixed>>
     */
    private function byName(array $rows): array
    {
        return array_column($rows, null, 'name');
    }

    public function test_group_companies_roll_up_into_the_parent_but_linked_companies_do_not(): void
    {
        $this->administrator();
        ['ute' => $ute, 'hooper' => $hooper, 'ab' => $ab, 'sub' => $sub] = $this->structure();
        $this->entry($this->role($ute, '100.00'), 'credit', '50.00');
        $this->entry($this->role($hooper), 'debit', '1000000.00');
        $this->entry($this->role($sub), 'debit', '200.00');
        $abRole = $this->role($ab);
        $this->entry($abRole, 'debit', '5000.00');
        $this->entry($this->role($hooper, '0.00', $abRole->association->person), 'debit', '3000.00');

        $data = $this->getJson('/api/v1/ledgers/companies')->assertOk()->json('data');
        $rows = $this->byName($data['companies']);

        $this->assertSame(['United Trade Express', 'Hooper Trading', 'AB Company', 'Hooper Sub'], array_slice(array_column($data['companies'], 'name'), 0, 4));
        $this->assertSame([0, 1, 2, 2], array_slice(array_column($data['companies'], 'depth'), 0, 4));
        $this->assertSame('1003000.00', $rows['Hooper Trading']['own']['balance']);
        $this->assertSame('1003200.00', $rows['Hooper Trading']['consolidated']['balance']);
        $this->assertSame('5000.00', $rows['AB Company']['own']['balance']);
        $this->assertFalse($rows['AB Company']['included_in_parent']);
        $this->assertTrue($rows['Hooper Sub']['included_in_parent']);
        $this->assertSame('50.00', $rows['United Trade Express']['own']['total_paid']);
        $this->assertSame('1003250.00', $rows['United Trade Express']['consolidated']['balance']);
        $this->assertSame('1003200.00', $rows['United Trade Express']['consolidated']['total_received']);
        $this->assertSame(4, $rows['United Trade Express']['consolidated']['entry_count']);
        $this->assertSame('1003250.00', $data['total']['balance']);
    }

    public function test_company_bank_accounts_add_to_the_bank_balance(): void
    {
        $this->administrator();
        ['ute' => $ute, 'hooper' => $hooper, 'ab' => $ab] = $this->structure();
        PersonBankAccount::factory()->create(['company_id' => $hooper->id, 'is_company' => true, 'opening_balance' => '700.00', 'opening_balance_date' => '2026-12-01']);
        PersonBankAccount::factory()->create(['company_id' => $ab->id, 'is_company' => true, 'opening_balance' => '90.00', 'opening_balance_date' => '2026-12-01']);

        $data = $this->getJson('/api/v1/ledgers/companies')->assertOk()->json('data');
        $rows = $this->byName($data['companies']);

        $this->assertTrue($data['bank_balances_shown']);
        $this->assertSame('700.00', $rows['Hooper Trading']['own']['bank_balance']);
        $this->assertSame(1, $rows['Hooper Trading']['own']['bank_accounts']);
        $this->assertSame('700.00', $rows['United Trade Express']['consolidated']['bank_balance']);
        $this->assertSame('90.00', $rows['AB Company']['own']['bank_balance']);
        $this->assertSame('0.00', $rows['United Trade Express']['own']['bank_balance']);
        $this->assertSame($ute->id, $data['companies'][0]['id']);
    }

    public function test_company_ledger_lists_every_party_and_can_include_group_companies(): void
    {
        $this->administrator();
        ['ute' => $ute, 'hooper' => $hooper, 'ab' => $ab, 'sub' => $sub] = $this->structure();
        $this->entry($this->role($hooper, '10.00'), 'debit', '100.00', '2026-12-01');
        $this->entry($this->role($hooper), 'credit', '30.00', '2026-12-03');
        $this->entry($this->role($sub), 'debit', '5.00', '2026-12-02');
        $this->entry($this->role($ab), 'debit', '999.00', '2026-12-02');

        $own = $this->getJson("/api/v1/ledgers/companies/{$hooper->id}")->assertOk();
        $own->assertJsonPath('data.summary.entry_count', 2)
            ->assertJsonPath('data.summary.opening_balance', '10.00')
            ->assertJsonPath('data.summary.closing_balance', '80.00');
        $this->assertSame(['110.00', '80.00'], array_column($own->json('data.entries'), 'balance'));
        $this->assertSame(['Hooper Trading', 'Hooper Trading'], array_column($own->json('data.entries'), 'company_name'));

        $group = $this->getJson("/api/v1/ledgers/companies/{$hooper->id}?include_group=1")->assertOk();
        $group->assertJsonPath('data.summary.entry_count', 3)
            ->assertJsonPath('data.summary.closing_balance', '85.00')
            ->assertJsonPath('data.companies_included', ['Hooper Trading', 'Hooper Sub']);
        $this->assertSame(['110.00', '115.00', '85.00'], array_column($group->json('data.entries'), 'balance'));

        $this->getJson("/api/v1/ledgers/companies/{$ute->id}?include_group=1&type=credit&from=2026-12-02")->assertOk()
            ->assertJsonPath('data.summary.entry_count', 1)
            ->assertJsonPath('data.summary.opening_balance', '110.00')
            ->assertJsonPath('data.entries.0.amount', '5.00');
    }

    public function test_link_type_is_kept_only_for_companies_with_a_parent(): void
    {
        $this->administrator();
        $parent = Company::factory()->create();
        $child = $this->createRecord('companies', ['name' => 'Child Co', 'parent_company_id' => $parent->id]);
        $this->assertSame(Company::GROUP, $child['parent_link']);
        $linked = $this->createRecord('companies', ['name' => 'Linked Co', 'parent_company_id' => $parent->id, 'parent_link' => Company::LINKED]);
        $this->assertSame(Company::LINKED, $linked['parent_link']);
        $main = $this->createRecord('companies', ['name' => 'Main Co', 'parent_link' => Company::LINKED]);
        $this->assertNull($main['parent_link']);
        $this->postJson('/api/v1/companies', ['name' => 'Odd Co', 'parent_company_id' => $parent->id, 'parent_link' => 'sister'])
            ->assertUnprocessable()->assertJsonValidationErrors('parent_link');
        $this->putJson("/api/v1/companies/{$linked['id']}", ['name' => 'Linked Co', 'parent_company_id' => null, 'version' => 1])->assertOk();
        $this->assertNull(Company::findOrFail($linked['id'])->parent_link);
    }

    public function test_company_ledgers_need_company_and_ledger_access(): void
    {
        $this->seed();
        $company = Company::factory()->create();

        $this->actingAs($this->operator(['companies.view']))->getJson('/api/v1/ledgers/companies')->assertForbidden();
        $this->actingAs($this->operator(['ledgers.view'], 'Ledger only'))->getJson("/api/v1/ledgers/companies/{$company->id}")->assertForbidden();
        $reader = $this->operator(['companies.view', 'ledgers.view'], 'Company ledger reader');
        $this->actingAs($reader)->getJson('/api/v1/ledgers/companies')->assertOk()->assertJsonPath('data.bank_balances_shown', false);
        $this->actingAs($reader)->getJson("/api/v1/ledgers/companies/{$company->id}")->assertOk();
        $closed = Company::factory()->create(['status' => false]);
        $this->actingAs($reader)->getJson("/api/v1/ledgers/companies/{$closed->id}")->assertNotFound();
    }
}
