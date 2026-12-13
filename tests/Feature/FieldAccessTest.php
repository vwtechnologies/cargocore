<?php

namespace Tests\Feature;

use App\Models\AuditEvent;
use App\Models\Person;
use App\Models\Role;
use App\Models\RoleFieldPermission;
use App\Models\User;
use App\Models\UserFieldPermission;
use Database\Seeders\DatabaseSeeder;
use Tests\ErpTestCase;

class FieldAccessTest extends ErpTestCase
{
    private User $manager;

    private User $clerk;

    private const PEOPLE_RIGHTS = ['view' => true, 'create' => true, 'update' => true, 'delete' => false, 'authorize_self' => false, 'input_authorized' => true, 'authorize_others' => false];

    /** A manager who may manage users and has full People rights, and a clerk who may view, add and edit people. */
    private function staff(): void
    {
        $this->seed(DatabaseSeeder::class);
        $this->manager = $this->admin(['users.view', 'users.update', 'people.view', 'people.create', 'people.update', 'audit.view', 'audit.revert', 'audit.sensitive']);
        $this->clerk = $this->operator(['people.view', 'people.create', 'people.update', 'audit.view', 'audit.revert', 'audit.sensitive'], 'Clerk');
    }

    private function superAdmin(): User
    {
        return User::factory()->create(['role_id' => Role::where('name', 'Super Admin')->value('id')]);
    }

    private function clerk(): User
    {
        return User::findOrFail($this->clerk->id);
    }

    /** @param array<string, array<string, string>> $fields */
    private function setFields(array $fields, ?User $user = null): void
    {
        $user ??= $this->clerk;
        $this->actingAs($this->manager)->putJson("/api/v1/access/forms/people/users/{$user->id}", [
            'version' => (int) User::whereKey($user->id)->value('version'), 'rights' => self::PEOPLE_RIGHTS, 'fields' => $fields,
        ])->assertOk();
    }

    private function person(): Person
    {
        return Person::factory()->create(['name' => 'Nasir Khan', 'cnic' => '1234512345671', 'ntn' => '000123', 'place' => 'Rawalpindi'])->refresh();
    }

    public function test_the_access_panel_shows_and_saves_each_fields_rule_for_one_user(): void
    {
        $this->staff();
        $this->setFields(['people' => ['cnic' => 'hidden', 'ntn' => 'read']]);

        $data = $this->getJson("/api/v1/access/forms/people/users/{$this->clerk->id}")->assertOk()->json('data');
        $people = collect($data['fields'])->firstWhere('entity', 'people');
        $fields = collect($people['fields'])->keyBy('key');
        $this->assertSame('People', $people['label']);
        $this->assertSame(['hidden', 'role', 'user'], [$fields['cnic']['access'], $fields['name']['source'], $fields['cnic']['source']]);
        $this->assertSame('read', $fields['ntn']['access']);
        $this->assertSame('edit', $fields['ntn']['role_access']);
        $this->assertContains('contacts', array_column($data['fields'], 'entity'));

        $audit = AuditEvent::where(['entity' => 'user-access', 'record_id' => $this->clerk->id])->latest('id')->firstOrFail();
        $this->assertSame(['before' => 'Editable', 'after' => 'Hidden'], $audit->changes['People: CNIC']);

        $this->setFields(['people' => ['cnic' => 'edit']]);
        $this->assertDatabaseMissing('user_field_permissions', ['user_id' => $this->clerk->id, 'field' => 'cnic']);
        $this->assertDatabaseHas('user_field_permissions', ['user_id' => $this->clerk->id, 'field' => 'ntn', 'access' => 'read']);
    }

    public function test_hidden_fields_are_left_out_of_records_lists_search_exports_history_and_the_session(): void
    {
        $this->staff();
        $person = $this->person();
        $this->setFields(['people' => ['cnic' => 'hidden', 'city_id' => 'hidden']]);
        $this->actingAs($this->clerk());

        $this->assertEquals(['people' => ['cnic' => 'hidden', 'city_id' => 'hidden']], $this->getJson('/api/v1/session')->assertOk()->json('fields'));
        $record = $this->getJson("/api/v1/people/{$person->id}")->assertOk()->json('data');
        $this->assertArrayNotHasKey('cnic', $record);
        $this->assertArrayNotHasKey('city_name', $record);
        $this->assertSame('000123', $record['ntn']);
        $this->assertArrayNotHasKey('cnic', $this->getJson('/api/v1/people')->assertOk()->json('data.0'));
        $this->getJson('/api/v1/people?search=12345123')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/v1/people?search=Nasir')->assertOk()->assertJsonCount(1, 'data');

        $this->actingAs(User::factory()->create(['role_id' => $this->clerk->role_id]));
        $this->assertStringContainsString('CNIC', $this->get('/api/v1/exports/people')->assertOk()->streamedContent());
        $this->actingAs($this->clerk());
        $csv = $this->get('/api/v1/exports/people')->assertOk()->streamedContent();
        $this->assertStringNotContainsString('CNIC', $csv);
        $this->assertStringNotContainsString('1234512345671', $csv);
        $this->assertStringNotContainsString('Place', $csv);
        $this->assertStringContainsString('Nasir Khan', $csv);

        $this->actingAs($this->manager)->putJson("/api/v1/people/{$person->id}", ['name' => 'Nasir Khan', 'cnic' => '9999999999999', 'ntn' => '777', 'version' => $person->version])->assertOk();
        $event = AuditEvent::where(['entity' => 'people', 'action' => 'update', 'record_id' => $person->id])->latest('id')->firstOrFail();
        $changes = $this->actingAs($this->clerk())->getJson("/api/v1/audit/{$event->id}")->assertOk()->json('data.changes');
        $this->assertArrayNotHasKey('cnic', $changes);
        $this->assertArrayHasKey('ntn', $changes);
        $this->assertArrayNotHasKey('cnic', $this->getJson('/api/v1/audit')->assertOk()->json('data.0.changes'));
        $this->getJson("/api/v1/audit/{$event->id}")->assertOk()->assertJsonMissingPath('data.revert.fields.cnic');
    }

    public function test_read_only_fields_cannot_be_changed_and_hidden_or_unsent_fields_keep_their_value(): void
    {
        $this->staff();
        $person = $this->person();
        $this->setFields(['people' => ['cnic' => 'hidden', 'ntn' => 'read']]);
        $this->actingAs($this->clerk());

        $this->putJson("/api/v1/people/{$person->id}", ['name' => 'Nasir Khan', 'ntn' => '999', 'version' => $person->version])
            ->assertUnprocessable()->assertJsonPath('errors.ntn.0', 'You can\'t change NTN.');
        $this->putJson("/api/v1/people/{$person->id}", ['name' => 'Nasir Ali', 'ntn' => '000123', 'cnic' => '', 'version' => $person->version])->assertOk();
        $this->putJson("/api/v1/people/{$person->id}", ['name' => 'Nasir Ali Khan', 'cnic' => '5555555555555', 'version' => $person->version + 1])->assertOk();

        $person->refresh();
        $this->assertSame(['Nasir Ali Khan', '1234512345671', '000123', 'Rawalpindi'], [$person->name, $person->cnic, $person->ntn, $person->place]);

        $created = $this->postJson('/api/v1/people', ['name' => 'New Person', 'cnic' => '4444444444444', 'ntn' => ''])->assertCreated()->json('data');
        $this->assertNull(Person::findOrFail($created['id'])->cnic);
        $this->postJson('/api/v1/people', ['name' => 'Another Person', 'ntn' => '123'])->assertUnprocessable()->assertJsonPath('errors.ntn.0', 'You can\'t change NTN.');
    }

    public function test_a_required_field_the_user_cannot_fill_in_blocks_adding_records(): void
    {
        $this->staff();
        $this->setFields(['people' => ['name' => 'read']]);
        $this->actingAs($this->clerk());

        $this->assertFalse($this->getJson('/api/v1/session')->assertOk()->json('entities.people.capabilities.create'));
        $this->assertTrue($this->getJson('/api/v1/session')->json('entities.people.capabilities.update'));
        $this->postJson('/api/v1/people', ['name' => 'Blocked'])->assertUnprocessable()
            ->assertJsonPath('errors.name.0', 'You can\'t add records here, because Full name is read-only for you.');
        $this->assertDatabaseMissing('people', ['name' => 'Blocked']);
    }

    public function test_a_users_rule_replaces_the_roles_rule_and_nobody_can_give_more_field_access_than_they_have(): void
    {
        $this->staff();
        $person = $this->person();
        RoleFieldPermission::create(['role_id' => $this->clerk->role_id, 'entity' => 'people', 'field' => 'cnic', 'access' => 'hidden']);
        $this->actingAs($this->clerk());
        $this->assertArrayNotHasKey('cnic', $this->getJson("/api/v1/people/{$person->id}")->json('data'));

        $this->setFields(['people' => ['cnic' => 'edit']]);
        $this->assertDatabaseHas('user_field_permissions', ['user_id' => $this->clerk->id, 'field' => 'cnic', 'access' => 'edit']);
        $this->actingAs($this->clerk())->getJson("/api/v1/people/{$person->id}")->assertOk()->assertJsonPath('data.cnic', '1234512345671');
        $field = collect($this->actingAs($this->manager)->getJson("/api/v1/access/forms/people/users/{$this->clerk->id}")->json('data.fields.0.fields'))->firstWhere('key', 'cnic');
        $this->assertSame(['edit', 'hidden', 'user'], [$field['access'], $field['role_access'], $field['source']]);

        $this->setFields(['people' => ['cnic' => 'hidden']]);
        $this->assertDatabaseMissing('user_field_permissions', ['user_id' => $this->clerk->id, 'field' => 'cnic']);

        UserFieldPermission::create(['user_id' => $this->manager->id, 'entity' => 'people', 'field' => 'cnic', 'access' => 'read']);
        $this->actingAs(User::findOrFail($this->manager->id))->putJson("/api/v1/access/forms/people/users/{$this->clerk->id}", [
            'version' => (int) User::whereKey($this->clerk->id)->value('version'), 'rights' => self::PEOPLE_RIGHTS, 'fields' => ['people' => ['cnic' => 'edit']],
        ])->assertForbidden();
        $this->putJson("/api/v1/access/forms/people/users/{$this->clerk->id}", [
            'version' => (int) User::whereKey($this->clerk->id)->value('version'), 'rights' => self::PEOPLE_RIGHTS, 'fields' => ['people' => ['cnic' => 'read']],
        ])->assertOk();
        $this->putJson("/api/v1/access/forms/people/users/{$this->clerk->id}", [
            'version' => (int) User::whereKey($this->clerk->id)->value('version'), 'rights' => self::PEOPLE_RIGHTS, 'fields' => ['companies' => ['name' => 'read']],
        ])->assertUnprocessable();
    }

    public function test_a_hidden_branch_hides_the_bank_and_place_it_was_chosen_from_on_both_bank_account_forms(): void
    {
        $this->administrator();
        $country = $this->createRecord('countries', ['name' => 'Pakistan']);
        $city = $this->postJson("/api/v1/countries/{$country['id']}/cities", ['name' => 'Lahore'])->assertCreated()->json('data');
        $bank = $this->createRecord('banks', ['name' => 'Meezan Bank']);
        $branch = $this->postJson("/api/v1/banks/{$bank['id']}/branches", ['name' => 'Gulberg', 'country_id' => $country['id'], 'city_id' => $city['id']])->assertCreated()->json('data');
        $person = $this->createRecord('people', ['name' => 'Account Holder']);
        $account = $this->postJson("/api/v1/people/{$person['id']}/accounts", ['account_title' => 'Main', 'account_number' => '0101234567', 'bank_branch_id' => $branch['id'], 'bank_id' => $bank['id'], 'country_id' => $country['id'], 'city_id' => $city['id']])->assertCreated()->json('data');

        $viewer = $this->operator(['person-accounts.view', 'people.view', 'banks.view']);
        UserFieldPermission::create(['user_id' => $viewer->id, 'entity' => 'bank-accounts', 'field' => 'bank_branch_id', 'access' => 'hidden']);
        $this->actingAs($viewer);

        $this->assertSame(['bank_branch_id' => 'hidden', 'country_id' => 'hidden', 'city_id' => 'hidden', 'bank_id' => 'hidden'], $this->getJson('/api/v1/session')->json('fields.accounts'));
        foreach (["/api/v1/bank-accounts/{$account['id']}", "/api/v1/people/{$person['id']}/accounts/{$account['id']}"] as $url) {
            $data = $this->getJson($url)->assertOk()->json('data');
            $this->assertSame('Main', $data['account_title']);
            foreach (['bank_branch_id', 'branch_name', 'branch_code', 'bank_id', 'bank_name', 'bank_code', 'city_id', 'city_name', 'country_id', 'country_name'] as $key) {
                $this->assertArrayNotHasKey($key, $data, "$url still shows $key");
            }
        }
        $csv = $this->get('/api/v1/exports/bank-accounts')->assertOk()->streamedContent();
        $this->assertStringNotContainsString('Meezan', $csv);
        $this->assertStringNotContainsString('Gulberg', $csv);
    }

    public function test_read_only_fields_are_not_reverted_and_field_rule_changes_can_be_reverted(): void
    {
        $this->staff();
        $person = $this->person();
        $this->actingAs($this->manager)->putJson("/api/v1/people/{$person->id}", ['name' => 'Nasir Ali', 'ntn' => '777', 'version' => $person->version])->assertOk();
        $edit = AuditEvent::where(['entity' => 'people', 'action' => 'update', 'record_id' => $person->id])->latest('id')->firstOrFail();
        $this->setFields(['people' => ['ntn' => 'read']]);

        $this->actingAs($this->clerk());
        $this->getJson("/api/v1/audit/{$edit->id}")->assertOk()->assertJsonPath('data.revert.fields.ntn.revertable', false)
            ->assertJsonPath('data.revert.fields.ntn.reason', 'This field is read-only for you.');
        $this->postJson("/api/v1/audit/{$edit->id}/revert")->assertCreated();
        $person->refresh();
        $this->assertSame(['Nasir Khan', '777'], [$person->name, $person->ntn]);

        $this->actingAs($this->superAdmin());
        $access = AuditEvent::where(['entity' => 'user-access', 'record_id' => $this->clerk->id])->latest('id')->firstOrFail();
        $this->postJson("/api/v1/audit/{$access->id}/revert")->assertCreated();
        $this->assertDatabaseMissing('user_field_permissions', ['user_id' => $this->clerk->id, 'field' => 'ntn']);
    }

    public function test_super_admin_sets_a_roles_field_rules_as_a_template_and_the_change_is_audited_and_revertable(): void
    {
        $this->staff();
        $role = Role::findOrFail($this->clerk->role_id);
        $this->actingAs($this->manager)->getJson("/api/v1/access/forms/people/roles/{$role->id}")->assertForbidden();

        $this->actingAs($this->superAdmin());
        $this->putJson("/api/v1/access/forms/people/roles/{$role->id}", ['version' => $role->version, 'fields' => ['people' => ['cnic' => 'hidden', 'ntn' => 'read']]])
            ->assertOk()->assertJsonPath('data.fields.0.fields.2.access', 'hidden');
        $this->putJson("/api/v1/access/forms/people/roles/{$role->id}", ['version' => $role->version, 'fields' => []])->assertConflict();
        $this->assertSame(['people' => ['cnic' => 'hidden', 'ntn' => 'read']], $this->clerk()->fieldRules());
        $this->putJson('/api/v1/access/forms/people/roles/'.Role::where('name', 'Super Admin')->value('id'), ['version' => 1, 'fields' => []])->assertUnprocessable();

        $event = AuditEvent::where(['entity' => 'role-field-access', 'record_id' => $role->id])->sole();
        $this->assertSame(['before' => 'Editable', 'after' => 'Hidden'], $event->changes['People: CNIC']);
        $this->postJson("/api/v1/audit/{$event->id}/revert")->assertCreated();
        $this->assertSame([], $this->clerk()->fieldRules());
    }
}
