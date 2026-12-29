<?php

namespace Tests\Feature;

use App\Models\AuditEvent;
use App\Models\BankBranch;
use App\Models\Person;
use App\Models\PersonBankAccount;
use Tests\ErpTestCase;

class BankAccountServicesTest extends ErpTestCase
{
    /**
     * @param  array<string, mixed>  $overrides
     * @return array<string, mixed>
     */
    private function accountFields(BankBranch $branch, array $overrides = []): array
    {
        return array_replace(['account_title' => 'Operating account', 'account_number' => '00123456', 'country_id' => $branch->city->country_id, 'city_id' => $branch->city_id, 'bank_id' => $branch->bank_id, 'bank_branch_id' => $branch->id], $overrides);
    }

    public function test_an_account_keeps_its_contact_numbers_internet_banking_and_activated_services(): void
    {
        $this->administrator();
        $branch = BankBranch::factory()->create();
        $account = $this->createRecord('bank-accounts', $this->accountFields($branch, [
            'account_opening_date' => '2024-03-15',
            'mobile_number' => '0300-1111111',
            'mobile_number_2' => '0300-2222222',
            'contact_number_1' => '051-1111111',
            'contact_number_2' => '051-2222222',
            'contact_number_3' => '051-3333333',
            'account_email' => 'accounts@example.com',
            'sms_number_1' => '0300-4444444',
            'sms_number_1_with_balance' => true,
            'sms_number_2' => '0300-5555555',
            'sms_number_2_with_balance' => false,
            'internet_banking_link_1' => 'https://bank.example.com/login',
            'internet_banking_link_2' => 'https://corporate.example.com',
            'internet_banking_username' => 'ops.user',
            'internet_banking_status' => 'Activated',
            'internet_banking_types' => ['App', 'Business'],
            'email_statement_periods' => ['Monthly', 'Yearly'],
            'sms_alert' => 'All Transactions',
        ]));

        $this->getJson("/api/v1/bank-accounts/{$account['id']}")->assertOk()
            ->assertJsonPath('data.account_opening_date', '2024-03-15')
            ->assertJsonPath('data.contact_number_3', '051-3333333')
            ->assertJsonPath('data.sms_number_1_with_balance', true)
            ->assertJsonPath('data.sms_number_2_with_balance', false)
            ->assertJsonPath('data.internet_banking_types', ['App', 'Business'])
            ->assertJsonPath('data.email_statement_periods', ['Monthly', 'Yearly'])
            ->assertJsonPath('data.internet_banking_status', 'Activated')
            ->assertJsonPath('data.sms_alert', 'All Transactions');
    }

    public function test_the_holder_cnic_and_name_come_from_the_linked_person(): void
    {
        $this->administrator();
        $branch = BankBranch::factory()->create();
        $person = Person::factory()->create(['name' => 'Haji Liaqat Ali', 'cnic' => '3520212345671']);
        $account = $this->createRecord('bank-accounts', $this->accountFields($branch, ['person_id' => $person->id, 'account_holder_cnic' => '4210199999991']));
        $this->assertSame('3520212345671', $account['account_holder_cnic']);
        $this->assertSame('Haji Liaqat Ali', $account['account_holder_name']);

        $this->putJson("/api/v1/bank-accounts/{$account['id']}", $this->accountFields($branch, ['person_id' => $person->id, 'account_holder_name' => 'Liaqat Ali', 'account_holder_cnic' => '4210199999991', 'version' => $account['version']]))
            ->assertOk()->assertJsonPath('data.account_holder_cnic', '3520212345671')->assertJsonPath('data.account_holder_name', 'Liaqat Ali');

        $withoutCnic = Person::factory()->create(['cnic' => null]);
        $typed = $this->createRecord('bank-accounts', $this->accountFields($branch, ['account_number' => '777', 'person_id' => $withoutCnic->id, 'account_holder_cnic' => '4210199999991']));
        $this->assertSame('4210199999991', $typed['account_holder_cnic']);
    }

    public function test_parent_names_are_picked_from_the_linked_person_or_typed_in(): void
    {
        $this->administrator();
        $branch = BankBranch::factory()->create();
        $saved = $this->createRecord('people', ['name' => 'Muhammad Ahmed', 'father_husband_name' => 'Haji Liaqat Ali', 'mother_name' => 'Amina Bibi']);
        $this->assertSame('Amina Bibi', $saved['mother_name']);
        $picked = $this->createRecord('bank-accounts', $this->accountFields($branch, ['person_id' => $saved['id']]));
        $this->assertSame('Haji Liaqat Ali', $picked['father_name']);
        $this->assertSame('Amina Bibi', $picked['mother_name']);

        $without = Person::factory()->create(['father_husband_name' => null, 'mother_name' => null]);
        $typed = $this->createRecord('bank-accounts', $this->accountFields($branch, ['account_number' => '777', 'person_id' => $without->id, 'father_name' => 'Typed Father', 'mother_name' => 'Typed Mother']));
        $this->assertSame('Typed Father', $typed['father_name']);
        $this->assertSame('Typed Mother', $typed['mother_name']);

        $event = AuditEvent::where(['entity' => 'bank-accounts', 'action' => 'create', 'record_id' => $typed['id']])->latest('id')->firstOrFail();
        $this->actingAs($this->operator(['audit.view']))->getJson("/api/v1/audit/{$event->id}")->assertOk()
            ->assertJsonPath('data.changes.mother_name.after', '[hidden]');
    }

    public function test_an_account_keeps_its_second_signatory(): void
    {
        $this->administrator();
        $branch = BankBranch::factory()->create();
        foreach (PersonBankAccount::SIGNATORY_TYPES as $index => $type) {
            $account = $this->createRecord('bank-accounts', $this->accountFields($branch, ['account_number' => "90{$index}", 'second_signatory_name' => 'Muhammad Ahmed', 'second_signatory_type' => $type]));
            $this->assertSame('Muhammad Ahmed', $account['second_signatory_name']);
            $this->assertSame($type, $account['second_signatory_type']);
        }
    }

    public function test_service_choices_must_be_from_their_options(): void
    {
        $this->administrator();
        $branch = BankBranch::factory()->create();
        foreach ([
            'email_statement_periods' => ['Weekly'],
            'internet_banking_types' => ['Desktop'],
            'sms_alert' => 'Sometimes',
            'internet_banking_status' => 'Paused',
            'second_signatory_type' => 'Anyone',
        ] as $field => $value) {
            $errorKey = is_array($value) ? $field.'.0' : $field;
            $this->postJson('/api/v1/bank-accounts', $this->accountFields($branch, [$field => $value]))
                ->assertUnprocessable()->assertJsonValidationErrors($errorKey);
        }
        $this->assertDatabaseCount('person_bank_accounts', 0);
    }

    public function test_the_with_balance_tick_is_cleared_without_an_sms_number(): void
    {
        $this->administrator();
        $branch = BankBranch::factory()->create();
        $account = $this->createRecord('bank-accounts', $this->accountFields($branch, ['sms_number_1_with_balance' => true, 'sms_number_2' => '0300-1', 'sms_number_2_with_balance' => true]));

        $this->assertFalse($account['sms_number_1_with_balance']);
        $this->assertTrue($account['sms_number_2_with_balance']);
    }

    public function test_internet_banking_links_must_differ(): void
    {
        $this->administrator();
        $branch = BankBranch::factory()->create();
        $this->postJson('/api/v1/bank-accounts', $this->accountFields($branch, ['internet_banking_link_1' => 'https://bank.example.com', 'internet_banking_link_3' => 'https://BANK.example.com/']))
            ->assertUnprocessable()->assertJsonValidationErrors('internet_banking_link_2');
    }

    public function test_new_numbers_and_login_are_hidden_in_the_audit_without_the_sensitive_right(): void
    {
        $this->administrator();
        $branch = BankBranch::factory()->create();
        $account = $this->createRecord('bank-accounts', $this->accountFields($branch, ['sms_number_1' => '0300-4444444', 'internet_banking_username' => 'ops.user']));
        $event = AuditEvent::where(['entity' => 'bank-accounts', 'action' => 'create', 'record_id' => $account['id']])->latest('id')->firstOrFail();

        $this->actingAs($this->operator(['audit.view']))->getJson("/api/v1/audit/{$event->id}")->assertOk()
            ->assertJsonPath('data.changes.sms_number_1.after', '[hidden]')
            ->assertJsonPath('data.changes.internet_banking_username.after', '[hidden]');
    }
}
