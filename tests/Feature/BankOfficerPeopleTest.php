<?php

namespace Tests\Feature;

use App\Models\Bank;
use App\Models\BankBranch;
use App\Models\BankOfficer;
use App\Models\Person;
use App\Models\PersonContact;
use App\Models\UserFieldPermission;
use Tests\ErpTestCase;

class BankOfficerPeopleTest extends ErpTestCase
{
    public function test_a_new_officer_name_adds_the_person_and_their_contact_to_personal_info(): void
    {
        $this->administrator();
        $bank = Bank::factory()->create(['name' => 'Meezan Bank']);
        $branch = BankBranch::factory()->create(['bank_id' => $bank->id, 'name' => 'Clifton']);

        $officer = $this->createRecord('banks/'.$bank->id.'/officers', [
            'new_person_name' => '  Ali   Raza ', 'bank_branch_id' => $branch->id, 'designation' => 'Manager',
            'contact_number' => '0300-1111111', 'contact_number_2' => '021-2222222', 'contact_number_3' => '0321-3333333', 'email' => 'ali@example.test',
        ]);

        $person = Person::findOrFail($officer['person_id']);
        $this->assertSame('Ali Raza', $person->name);
        $this->assertSame('PER-'.str_pad((string) $person->id, 6, '0', STR_PAD_LEFT), $person->code);
        $contact = PersonContact::findOrFail($officer['person_contact_id']);
        $this->assertSame($person->id, $contact->person_id);
        $this->assertSame('Meezan Bank - Clifton', $contact->label);
        $this->assertSame(['0300-1111111', '021-2222222', '0321-3333333', 'ali@example.test'], [$contact->mobile, $contact->phone, $contact->other_number, $contact->email]);
        $this->getJson('/api/v1/people/'.$person->id)->assertOk()
            ->assertJsonPath('data.is_bank_officer', true)
            ->assertJsonPath('data.bank_roles.0.bank_name', 'Meezan Bank')
            ->assertJsonPath('data.bank_roles.0.branch_name', 'Clifton')
            ->assertJsonPath('data.bank_roles.0.designation', 'Manager');
        $this->assertDatabaseHas('audit_events', ['entity' => 'people', 'action' => 'create', 'record_id' => $person->id]);
        $this->assertDatabaseHas('audit_events', ['entity' => 'contacts', 'action' => 'create', 'record_id' => $contact->id]);
    }

    public function test_bank_officers_can_be_filtered_in_personal_info(): void
    {
        $this->administrator();
        $officer = BankOfficer::factory()->create();
        Person::factory()->create();

        $this->getJson('/api/v1/people?bank_officer=1')->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $officer->person_id);
    }

    public function test_adding_a_name_already_in_personal_info_warns_before_creating_anyone(): void
    {
        $this->administrator();
        $bank = Bank::factory()->create();
        $existing = Person::factory()->create(['name' => 'Ali Raza']);
        $byNumber = Person::factory()->create(['name' => 'Someone Else']);
        PersonContact::factory()->create(['person_id' => $byNumber->id, 'mobile' => '0300 4444444', 'email' => null]);

        $this->postJson('/api/v1/banks/'.$bank->id.'/officers', ['new_person_name' => 'ali  raza', 'designation' => 'Manager'])
            ->assertUnprocessable()
            ->assertJsonPath('code', 'duplicate_person')
            ->assertJsonPath('duplicates.0.id', $existing->id)
            ->assertJsonPath('duplicates.0.matched_on', 'name');
        $this->postJson('/api/v1/banks/'.$bank->id.'/officers', ['new_person_name' => 'New Name', 'designation' => 'Manager', 'contact_number' => '0300-4444444'])
            ->assertUnprocessable()
            ->assertJsonPath('duplicates.0.id', $byNumber->id)
            ->assertJsonPath('duplicates.0.matched_on', 'contact');
        $this->assertDatabaseCount('people', 2);
        $this->assertDatabaseCount('bank_officers', 0);

        $this->getJson('/api/v1/bank-officer-people/matches?name=ALI+RAZA')->assertOk()->assertJsonPath('data.0.id', $existing->id);

        $officer = $this->createRecord('banks/'.$bank->id.'/officers', ['new_person_name' => 'Ali Raza', 'allow_duplicate_person' => true, 'designation' => 'Manager']);
        $this->assertNotSame($existing->id, $officer['person_id']);
        $this->assertDatabaseCount('people', 3);
        $this->assertNull($officer['person_contact_id']);
    }

    public function test_an_existing_persons_contact_is_used_and_kept_in_step_both_ways(): void
    {
        $this->administrator();
        $bank = Bank::factory()->create();
        $person = Person::factory()->create();
        $contact = PersonContact::factory()->create(['person_id' => $person->id, 'label' => 'Office', 'mobile' => '0300-1111111', 'email' => 'old@example.test']);

        $this->getJson('/api/v1/bank-officer-people/'.$person->id.'/contacts')->assertOk()->assertJsonPath('data.0.mobile', '0300-1111111');
        $officer = $this->createRecord('banks/'.$bank->id.'/officers', ['person_id' => $person->id, 'person_contact_id' => $contact->id, 'designation' => 'Manager', 'contact_number' => '0300-1111111', 'email' => 'new@example.test']);
        $this->assertSame($contact->id, $officer['person_contact_id']);
        $this->assertSame('new@example.test', $contact->fresh()->email);
        $this->assertSame('Office', $contact->fresh()->label);
        $this->assertDatabaseCount('person_contacts', 1);

        $contact->refresh();
        $this->putJson('/api/v1/people/'.$person->id.'/contacts/'.$contact->id, ['label' => 'Office', 'mobile' => '0333-9999999', 'phone' => '042-1234567', 'other_number' => '0345-7654321', 'email' => 'changed@example.test', 'status' => true, 'version' => $contact->version])->assertOk();
        $officer = BankOfficer::findOrFail($officer['id']);
        $this->assertSame(['0333-9999999', '042-1234567', '0345-7654321', 'changed@example.test'], [$officer->contact_number, $officer->contact_number_2, $officer->contact_number_3, $officer->email]);
        $this->assertDatabaseHas('audit_events', ['entity' => 'officers', 'action' => 'update', 'record_id' => $officer->id]);

        $this->deleteJson('/api/v1/people/'.$person->id.'/contacts/'.$contact->id, ['version' => $contact->fresh()->version])->assertNoContent();
        $this->assertNull($officer->fresh()->person_contact_id);
        $this->assertSame('0333-9999999', $officer->fresh()->contact_number);
    }

    public function test_editing_the_officer_updates_the_linked_contact_and_a_new_person_gets_their_own(): void
    {
        $this->administrator();
        $bank = Bank::factory()->create(['name' => 'HBL']);
        $first = Person::factory()->create();
        $second = Person::factory()->create();
        $officer = $this->createRecord('banks/'.$bank->id.'/officers', ['person_id' => $first->id, 'designation' => 'Manager', 'contact_number' => '0300-1111111']);
        $contactId = $officer['person_contact_id'];
        $this->assertSame('HBL - Bank-wide', PersonContact::findOrFail($contactId)->label);

        $officer = $this->putJson('/api/v1/banks/'.$bank->id.'/officers/'.$officer['id'], ['person_id' => $first->id, 'designation' => 'Manager', 'contact_number' => '0300-2222222', 'version' => $officer['version']])->assertOk()->json('data');
        $this->assertSame($contactId, $officer['person_contact_id']);
        $this->assertSame('0300-2222222', PersonContact::findOrFail($contactId)->mobile);

        $officer = $this->putJson('/api/v1/banks/'.$bank->id.'/officers/'.$officer['id'], ['person_id' => $second->id, 'designation' => 'Manager', 'contact_number' => '0300-3333333', 'version' => $officer['version']])->assertOk()->json('data');
        $this->assertNotSame($contactId, $officer['person_contact_id']);
        $this->assertSame($second->id, PersonContact::findOrFail($officer['person_contact_id'])->person_id);
        $this->assertSame('0300-2222222', PersonContact::findOrFail($contactId)->mobile);
    }

    public function test_officer_lookups_and_new_people_need_the_matching_rights(): void
    {
        $this->seed();
        $bank = Bank::factory()->create();
        $person = Person::factory()->create();
        $viewer = $this->operator(['banks.view', 'people.view']);
        $this->actingAs($viewer)->getJson('/api/v1/bank-officer-people/matches?name=x')->assertForbidden();
        $this->actingAs($viewer)->getJson('/api/v1/bank-officer-people/'.$person->id.'/contacts')->assertForbidden();

        $editor = $this->operator(['banks.view', 'banks.create', 'people.view'], 'Bank editor');
        $this->actingAs($editor)->postJson('/api/v1/banks/'.$bank->id.'/officers', ['new_person_name' => 'Fresh Name', 'designation' => 'Manager'])->assertForbidden();
        $this->assertDatabaseCount('people', 1);
    }

    public function test_bank_roles_can_be_added_and_edited_from_the_person_and_respect_hidden_officer_fields(): void
    {
        $this->seed();
        $bank = Bank::factory()->create(['name' => 'Habib Bank']);
        $person = Person::factory()->create();
        $contact = PersonContact::create(['person_id' => $person->id, 'label' => 'Work', 'mobile' => '0300-5555555', 'email' => 'work@example.test', 'status' => true]);
        $editor = $this->operator(['banks.view', 'banks.create', 'banks.update', 'people.view', 'people.update'], 'Bank editor');
        $this->actingAs($editor);

        $officer = $this->createRecord('banks/'.$bank->id.'/officers', [
            'person_id' => $person->id, 'person_contact_id' => $contact->id, 'designation' => 'Manager',
            'contact_number' => '0300-5555555', 'email' => 'work@example.test',
        ]);
        $role = $this->getJson('/api/v1/people/'.$person->id)->assertOk()->json('data.bank_roles.0');
        $this->assertSame([$officer['id'], $bank->id, $contact->id, '0300-5555555', 'work@example.test'], [$role['id'], $role['bank_id'], $role['person_contact_id'], $role['contact_number'], $role['email']]);

        $this->putJson('/api/v1/banks/'.$bank->id.'/officers/'.$role['id'], [
            'person_id' => $person->id, 'person_contact_id' => $contact->id, 'designation' => 'Branch Manager',
            'contact_number' => '0300-6666666', 'email' => 'work@example.test', 'status' => true, 'version' => $role['version'],
        ])->assertOk();
        $this->assertSame('Branch Manager', BankOfficer::findOrFail($role['id'])->designation);
        $this->assertSame('0300-6666666', $contact->refresh()->mobile);

        UserFieldPermission::create(['user_id' => $editor->id, 'entity' => 'officers', 'field' => 'email', 'access' => 'hidden']);
        $role = $this->actingAs($editor->fresh())->getJson('/api/v1/people/'.$person->id)->assertOk()->json('data.bank_roles.0');
        $this->assertArrayNotHasKey('email', $role);
        $this->assertSame('Branch Manager', $role['designation']);
    }
}
