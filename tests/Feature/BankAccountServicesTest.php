<?php

namespace Tests\Feature;

use App\Models\AuditEvent;
use App\Models\BankBranch;
use App\Models\Company;
use App\Models\Person;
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

    public function test_holder_details_stay_as_typed_whatever_person_info_says(): void
    {
        $this->administrator();
        $branch = BankBranch::factory()->create();
        $person = Person::factory()->create(['name' => 'Haji Liaqat Ali', 'cnic' => '3520212345671']);
        $account = $this->createRecord('bank-accounts', $this->accountFields($branch, ['person_id' => $person->id, 'account_holder_name' => 'Liaqat Aly', 'account_holder_cnic' => '42101-9999999-1']));
        $this->assertSame('Liaqat Aly', $account['account_holder_name']);
        $this->assertSame('4210199999991', $account['account_holder_cnic']);

        $blank = $this->createRecord('bank-accounts', $this->accountFields($branch, ['account_number' => '777', 'person_id' => $person->id]));
        $this->assertNull($blank['account_holder_name']);
        $this->assertNull($blank['account_holder_cnic']);
    }

    public function test_a_joint_account_links_up_to_three_people_and_shows_under_each(): void
    {
        $this->administrator();
        $branch = BankBranch::factory()->create();
        [$first, $second, $third, $outsider] = Person::factory()->count(4)->create()->all();
        $account = $this->createRecord('bank-accounts', $this->accountFields($branch, ['held_as' => 'Joint Account', 'person_id' => $first->id, 'second_person_id' => $second->id, 'third_person_id' => $third->id]));
        $this->assertSame([$first->name, $second->name, $third->name], [$account['person_name'], $account['second_person_name'], $account['third_person_name']]);

        foreach ([$first, $second, $third] as $holder) {
            $this->getJson("/api/v1/people/{$holder->id}/accounts")->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $account['id']);
        }
        $this->getJson("/api/v1/people/{$outsider->id}/accounts")->assertOk()->assertJsonCount(0, 'data');
        $this->getJson("/api/v1/people/{$outsider->id}/accounts/{$account['id']}")->assertNotFound();
        $this->getJson('/api/v1/bank-accounts?context=management&search='.urlencode($third->name))->assertOk()->assertJsonPath('data.0.id', $account['id']);

        $this->putJson("/api/v1/people/{$second->id}/accounts/{$account['id']}", $this->accountFields($branch, ['held_as' => 'Joint Account', 'second_person_id' => $second->id, 'third_person_id' => $third->id, 'short_title' => 'Joint', 'version' => $account['version']]))
            ->assertOk()->assertJsonPath('data.person_id', $first->id)->assertJsonPath('data.short_title', 'Joint');
        $this->deleteJson("/api/v1/people/{$third->id}", ['version' => $third->refresh()->version])->assertUnprocessable();
    }

    public function test_a_quick_row_edit_keeps_the_linked_people_and_the_kind_of_account(): void
    {
        $this->administrator();
        $branch = BankBranch::factory()->create();
        [$first, $second] = Person::factory()->count(2)->create()->all();
        $account = $this->createRecord('bank-accounts', $this->accountFields($branch, ['held_as' => 'Joint Account', 'person_id' => $first->id, 'second_person_id' => $second->id, 'account_holder_name' => 'As The Bank Has It']));

        $this->putJson("/api/v1/people/{$first->id}/accounts/{$account['id']}", $this->accountFields($branch, ['account_title' => 'New Title', 'version' => $account['version']]))
            ->assertOk()
            ->assertJsonPath('data.held_as', 'Joint Account')
            ->assertJsonPath('data.second_person_id', $second->id)
            ->assertJsonPath('data.account_holder_name', 'As The Bank Has It');
    }

    public function test_linking_more_people_needs_the_kind_of_account_and_different_people(): void
    {
        $this->administrator();
        $branch = BankBranch::factory()->create();
        [$first, $second] = Person::factory()->count(2)->create()->all();
        foreach ([
            'held_as' => ['person_id' => $first->id, 'second_person_id' => $second->id],
            'person_id' => ['held_as' => 'Joint Account', 'second_person_id' => $second->id],
            'second_person_id' => ['held_as' => 'Joint Account', 'person_id' => $first->id, 'second_person_id' => $first->id],
        ] as $errorKey => $fields) {
            $this->postJson('/api/v1/bank-accounts', $this->accountFields($branch, $fields))->assertUnprocessable()->assertJsonValidationErrors($errorKey);
        }
        $this->postJson('/api/v1/bank-accounts', $this->accountFields($branch, ['held_as' => 'Individual', 'person_id' => $first->id, 'second_person_id' => $second->id]))->assertUnprocessable()->assertJsonValidationErrors('held_as');
    }

    public function test_a_firm_account_links_the_firm_and_its_people_without_parent_names(): void
    {
        $this->administrator();
        $branch = BankBranch::factory()->create();
        $company = Company::factory()->create();
        $person = Person::factory()->create(['father_husband_name' => 'Haji Liaqat Ali']);
        $partner = Person::factory()->create();
        $account = $this->createRecord('bank-accounts', $this->accountFields($branch, ['held_as' => 'Company / Firm Account', 'company_id' => $company->id, 'person_id' => $person->id, 'second_person_id' => $partner->id]));
        $this->assertSame($company->name, $account['company_name']);
        $this->assertNull($account['father_name']);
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

    public function test_an_account_keeps_three_signatories(): void
    {
        $this->administrator();
        $branch = BankBranch::factory()->create();
        $signatories = [];
        foreach (['authorized' => '3520212345671', 'second' => '3520212345672', 'third' => '3520212345673'] as $signatory => $cnic) {
            $signatories += ["{$signatory}_signatory_name" => "Signatory {$signatory}", "{$signatory}_signatory_cnic" => $cnic, "{$signatory}_signatory_type" => 'Joint Both Must'];
        }
        $account = $this->createRecord('bank-accounts', $this->accountFields($branch, $signatories));
        $this->assertSame($signatories, array_intersect_key(array_replace($signatories, $account), $signatories));
        $this->postJson('/api/v1/bank-accounts', $this->accountFields($branch, ['account_number' => '777', 'third_signatory_cnic' => '123']))->assertUnprocessable()->assertJsonValidationErrors('third_signatory_cnic');

        $event = AuditEvent::where(['entity' => 'bank-accounts', 'action' => 'create', 'record_id' => $account['id']])->latest('id')->firstOrFail();
        $export = $this->get('/api/v1/exports/bank-accounts')->assertOk()->streamedContent();
        $this->assertStringContainsString('35202-1234567-3', $export);
        $this->actingAs($this->operator(['audit.view']))->getJson("/api/v1/audit/{$event->id}")->assertOk()->assertJsonPath('data.changes.third_signatory_cnic.after', '[hidden]');
    }

    public function test_an_account_keeps_the_ntn_given_to_the_bank_and_its_signing_rule(): void
    {
        $this->administrator();
        $branch = BankBranch::factory()->create();
        $signatories = ['authorized_signatory_name' => 'First Partner', 'second_signatory_name' => 'Mandate Holder', 'second_signatory_type' => 'Mandate'];
        $account = $this->createRecord('bank-accounts', $this->accountFields($branch, [...$signatories, 'account_ntn' => '7654321-0', 'signing_rule' => 'Both / All Must Sign']));
        $this->assertSame(['7654321-0', 'Both / All Must Sign', 'Mandate'], [$account['account_ntn'], $account['signing_rule'], $account['second_signatory_type']]);

        $event = AuditEvent::where(['entity' => 'bank-accounts', 'action' => 'create', 'record_id' => $account['id']])->latest('id')->firstOrFail();
        $export = $this->get('/api/v1/exports/bank-accounts')->assertOk()->streamedContent();
        $this->assertStringContainsString('7654321-0', $export);
        $this->assertStringContainsString('Both / All Must Sign', $export);

        $renamed = $this->putJson("/api/v1/bank-accounts/{$account['id']}", $this->accountFields($branch, ['short_title' => 'Firm', 'version' => $account['version']]))
            ->assertOk()->assertJsonPath('data.signing_rule', 'Both / All Must Sign')->json('data');
        $this->putJson("/api/v1/bank-accounts/{$account['id']}", $this->accountFields($branch, ['second_signatory_name' => null, 'signing_rule' => 'Both / All Must Sign', 'version' => $renamed['version']]))
            ->assertOk()->assertJsonPath('data.signing_rule', null);

        $this->actingAs($this->operator(['audit.view']))->getJson("/api/v1/audit/{$event->id}")->assertOk()->assertJsonPath('data.changes.account_ntn.after', '[hidden]');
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
            'held_as' => 'Trust',
            'authorized_signatory_type' => 'Anyone',
            'second_signatory_type' => 'Anyone',
            'third_signatory_type' => 'Anyone',
            'signing_rule' => 'Sometimes',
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
