<?php

namespace Tests\Feature;

use App\Models\AuditEvent;
use App\Models\BusinessType;
use App\Models\City;
use App\Models\Company;
use App\Models\LedgerEntry;
use App\Models\LedgerVoucher;
use App\Models\Permission;
use App\Models\Person;
use App\Models\PersonBankAccount;
use App\Models\PersonClassification;
use App\Models\PersonCompany;
use App\Models\Role;
use App\Models\User;
use Tests\ErpTestCase;

class AuditRevertTest extends ErpTestCase
{
    private function lastEvent(string $entity, string $action, int $recordId): AuditEvent
    {
        return AuditEvent::where(['entity' => $entity, 'action' => $action, 'record_id' => $recordId])->latest('id')->firstOrFail();
    }

    /** @return array<string, mixed> */
    private function personInput(array $overrides = []): array
    {
        return ['name' => 'Nasir Khan', 'cnic' => '1234512345671', 'ntn' => '000123', 'place' => 'Rawalpindi', ...$overrides];
    }

    public function test_sensitive_values_are_stored_and_shown_only_with_the_sensitive_right_and_secrets_are_never_stored(): void
    {
        $this->administrator();
        $person = $this->createRecord('people', $this->personInput());
        $this->putJson("/api/v1/people/{$person['id']}", $this->personInput(['cnic' => '9999999999999', 'version' => $person['version']]))->assertOk();
        $event = $this->lastEvent('people', 'update', $person['id']);
        $this->assertSame(['before' => '1234512345671', 'after' => '9999999999999'], $event->changes['cnic']);

        $this->getJson("/api/v1/audit/{$event->id}")->assertOk()->assertJsonPath('data.changes.cnic.before', '1234512345671');
        $auditor = $this->operator(['audit.view']);
        $this->actingAs($auditor)->getJson("/api/v1/audit/{$event->id}")->assertOk()
            ->assertJsonPath('data.changes.cnic', ['before' => '[hidden]', 'after' => '[hidden]']);
        $this->actingAs($auditor)->getJson('/api/v1/audit')->assertOk()->assertJsonPath('data.0.changes.cnic.after', '[hidden]');
        $this->actingAs($this->operator(['audit.view', 'audit.sensitive'], 'Senior auditor'))->getJson("/api/v1/audit/{$event->id}")->assertOk()
            ->assertJsonPath('data.changes.cnic.after', '9999999999999');

        $this->actingAs(User::where('role_id', Role::where('name', 'Super Admin')->value('id'))->firstOrFail());
        $role = Role::where('name', 'USER')->value('id') ?? Role::factory()->create()->id;
        $this->postJson('/api/v1/users', ['name' => 'Clerk', 'username' => 'clerk', 'role_id' => $role, 'company_ids' => [], 'status' => true, 'password' => 'Secret-password-123', 'password_confirmation' => 'Secret-password-123'])->assertCreated();
        $changes = AuditEvent::where('entity', 'users')->where('action', 'create')->latest('id')->firstOrFail()->changes;
        $this->assertArrayNotHasKey('password', $changes);
        $this->assertStringNotContainsString('Secret-password-123', json_encode(AuditEvent::all()->pluck('changes')));
    }

    public function test_one_field_or_the_whole_edit_can_be_reverted_and_the_revert_is_audited(): void
    {
        $this->administrator();
        $person = $this->createRecord('people', $this->personInput());
        $saved = $this->putJson("/api/v1/people/{$person['id']}", $this->personInput(['name' => 'Nasir Ahmed', 'cnic' => '9999999999999', 'place' => 'Lahore', 'version' => $person['version']]))->assertOk()->json('data');
        $event = $this->lastEvent('people', 'update', $person['id']);

        $detail = $this->getJson("/api/v1/audit/{$event->id}")->assertOk()->json('data.revert');
        $this->assertTrue($detail['available']);
        $this->assertFalse($detail['whole_only']);
        $this->assertTrue($detail['fields']['name']['revertable']);
        $this->assertFalse($detail['fields']['version']['revertable']);
        $this->assertFalse($detail['fields']['name']['changed_since']);

        $revert = $this->postJson("/api/v1/audit/{$event->id}/revert", ['field' => 'name'])->assertCreated()->json('data');
        $this->assertSame('revert', $revert['action']);
        $this->assertSame($event->id, $revert['reverted_from_id']);
        $this->assertSame(['before' => 'Nasir Ahmed', 'after' => 'Nasir Khan'], $revert['changes']['name']);
        $fresh = Person::findOrFail($person['id']);
        $this->assertSame('Nasir Khan', $fresh->name);
        $this->assertSame('9999999999999', $fresh->cnic);
        $this->assertSame($saved['version'] + 1, $fresh->version);

        $this->getJson("/api/v1/audit/{$event->id}")->assertOk()->assertJsonPath('data.revert.fields.name.changed_since', true);
        $this->postJson("/api/v1/audit/{$event->id}/revert", ['field' => 'version'])->assertUnprocessable();

        $this->postJson("/api/v1/audit/{$event->id}/revert")->assertCreated();
        $fresh->refresh();
        $this->assertSame(['Nasir Khan', '1234512345671', 'Rawalpindi'], [$fresh->name, $fresh->cnic, $fresh->place]);

        $this->postJson("/api/v1/audit/{$revert['id']}/revert", ['field' => 'name'])->assertCreated();
        $this->assertSame('Nasir Ahmed', $fresh->refresh()->name);
    }

    public function test_reverting_an_added_record_deletes_it_and_reverting_a_deletion_restores_it_with_its_links(): void
    {
        $this->administrator();
        $city = City::factory()->create();
        $company = Company::factory()->create();
        $godown = $this->createRecord('godowns', ['name' => 'Port Godown', 'country_id' => $city->country_id, 'city_id' => $city->id, 'company_ids' => [$company->id]]);
        $created = $this->lastEvent('godowns', 'create', $godown['id']);
        $this->getJson("/api/v1/audit/{$created->id}")->assertOk()->assertJsonPath('data.revert.kind', 'created')->assertJsonPath('data.revert.whole_only', true);

        $undoCreate = $this->postJson("/api/v1/audit/{$created->id}/revert")->assertCreated()->json('data');
        $this->assertSoftDeleted('godowns', ['id' => $godown['id']]);
        $this->getJson("/api/v1/godowns/{$godown['id']}")->assertNotFound();

        $this->postJson("/api/v1/audit/{$undoCreate['id']}/revert")->assertCreated()->assertJsonPath('data.action', 'revert');
        $this->getJson("/api/v1/godowns/{$godown['id']}")->assertOk()->assertJsonPath('data.company_ids', [$company->id]);

        $current = $this->getJson("/api/v1/godowns/{$godown['id']}")->json('data');
        $this->deleteJson("/api/v1/godowns/{$godown['id']}", ['version' => $current['version']])->assertNoContent();
        $deleted = $this->lastEvent('godowns', 'delete', $godown['id']);
        $this->assertSame([$company->id], $deleted->changes['company_ids']['before']);
        $this->postJson("/api/v1/audit/{$deleted->id}/revert")->assertCreated();
        $this->getJson("/api/v1/godowns/{$godown['id']}")->assertOk()->assertJsonPath('data.company_ids', [$company->id]);
        $this->postJson("/api/v1/audit/{$deleted->id}/revert")->assertUnprocessable()->assertJsonValidationErrors('record');
    }

    public function test_reverting_needs_the_revert_right_and_the_forms_own_rights(): void
    {
        $this->administrator();
        $person = $this->createRecord('people', $this->personInput());
        $this->putJson("/api/v1/people/{$person['id']}", $this->personInput(['name' => 'Nasir Ahmed', 'cnic' => '9999999999999', 'version' => $person['version']]))->assertOk();
        $event = $this->lastEvent('people', 'update', $person['id']);

        $this->actingAs($this->operator(['audit.view', 'people.view', 'people.update']))->postJson("/api/v1/audit/{$event->id}/revert", ['field' => 'name'])->assertForbidden();
        $this->actingAs($this->operator(['audit.view', 'audit.revert', 'people.view'], 'Reverter'))->postJson("/api/v1/audit/{$event->id}/revert", ['field' => 'name'])->assertForbidden();
        $this->assertSame('Nasir Ahmed', Person::findOrFail($person['id'])->name);

        $editor = $this->operator(['audit.view', 'audit.revert', 'people.view', 'people.update'], 'Editor');
        $this->actingAs($editor)->getJson("/api/v1/audit/{$event->id}")->assertOk()
            ->assertJsonPath('data.revert.fields.cnic.revertable', false)->assertJsonPath('data.revert.fields.name.revertable', true);
        $this->actingAs($editor)->postJson("/api/v1/audit/{$event->id}/revert", ['field' => 'cnic'])->assertUnprocessable();
        $this->actingAs($editor)->postJson("/api/v1/audit/{$event->id}/revert")->assertCreated();
        $person = Person::findOrFail($person['id']);
        $this->assertSame(['Nasir Khan', '9999999999999'], [$person->name, $person->cnic]);
    }

    public function test_file_changes_sign_ins_and_older_redacted_values_cannot_be_reverted(): void
    {
        $admin = $this->administrator();
        $statement = AuditEvent::create(['user_id' => $admin->id, 'action' => 'import', 'entity' => 'bank-statements', 'record_id' => 1, 'changes' => []]);
        $login = AuditEvent::create(['user_id' => $admin->id, 'action' => 'login', 'entity' => 'users', 'record_id' => $admin->id, 'changes' => []]);
        $person = $this->createRecord('people', $this->personInput());
        $old = AuditEvent::create(['user_id' => $admin->id, 'action' => 'update', 'entity' => 'people', 'record_id' => $person['id'], 'changes' => ['cnic' => ['before' => '[redacted]', 'after' => '[redacted]']]]);

        $this->getJson("/api/v1/audit/{$statement->id}")->assertOk()->assertJsonPath('data.revert.available', false)
            ->assertJsonPath('data.revert.reason', 'Changes with files can\'t be reverted, because the original file is needed.');
        $this->postJson("/api/v1/audit/{$login->id}/revert")->assertUnprocessable();
        $this->getJson("/api/v1/audit/{$old->id}")->assertOk()->assertJsonPath('data.revert.available', false)
            ->assertJsonPath('data.revert.fields.cnic.reason', 'The old value wasn\'t recorded.')
            ->assertJsonPath('data.revert.fields.cnic.changed_since', false);
    }

    public function test_a_deleted_or_edited_ledger_entry_is_put_back_as_a_whole(): void
    {
        $this->travelTo('2026-12-08 12:00:00');
        $this->administrator();
        $party = Person::factory()->create(['name' => 'Nasir']);
        $owner = Person::factory()->create(['name' => 'Our Business']);
        $company = Company::factory()->create();
        $association = PersonCompany::factory()->create(['person_id' => $party->id, 'company_id' => $company->id]);
        $maal = PersonClassification::factory()->create(['person_company_id' => $association->id, 'business_type_id' => BusinessType::firstOrCreate(['name' => 'Maal'])->id, 'opening_balance' => '0.00']);
        $bank = PersonBankAccount::factory()->create(['person_id' => $owner->id, 'opening_balance' => '0.00', 'opening_balance_date' => '2026-10-01', 'is_our_account' => true]);
        $line = ['party_person_id' => $party->id, 'person_classification_id' => $maal->id, 'person_bank_account_id' => $bank->id, 'payment_mode' => 'bank', 'amount' => '2000', 'bank_comment' => null, 'party_comment' => 'Advance'];
        $voucher = ['entry_date' => '2026-12-07', 'direction' => 'received', 'combine_bank' => false, 'combine_party' => false];

        $saved = $this->postJson('/api/v1/ledgers/vouchers', [...$voucher, 'lines' => [$line]])->assertCreated()->json('data');
        $this->putJson("/api/v1/ledgers/vouchers/{$saved['id']}", [...$voucher, 'version' => $saved['version'], 'lines' => [['id' => $saved['lines'][0]['id'], ...$line, 'amount' => '1500'], [...$line, 'amount' => '500']]])->assertOk();
        $edit = $this->lastEvent('ledger-vouchers', 'update', $saved['id']);
        $this->getJson("/api/v1/audit/{$edit->id}")->assertOk()->assertJsonPath('data.revert.whole_only', true);
        $this->postJson("/api/v1/audit/{$edit->id}/revert", ['field' => 'lines'])->assertUnprocessable();
        $this->postJson("/api/v1/audit/{$edit->id}/revert")->assertCreated();
        $entries = LedgerEntry::where('ledger_voucher_id', $saved['id'])->get();
        $this->assertSame(['2000.00'], $entries->pluck('amount')->all());
        $this->assertSame($saved['lines'][0]['id'], $entries->first()->id);

        $current = LedgerVoucher::findOrFail($saved['id']);
        $this->deleteJson("/api/v1/ledgers/vouchers/{$saved['id']}", ['version' => $current->version])->assertNoContent();
        $deleted = $this->lastEvent('ledger-vouchers', 'delete', $saved['id']);
        $this->postJson("/api/v1/audit/{$deleted->id}/revert")->assertCreated();
        $restored = LedgerVoucher::findOrFail($saved['id']);
        $entry = $restored->entries()->sole();
        $this->assertSame(['2000.00', 'Advance', $party->id], [$entry->amount, $entry->notes, (int) $entry->sender_person_id]);
    }

    public function test_account_role_settings_and_form_access_edits_can_be_reverted(): void
    {
        $this->administrator();
        $clerkRole = Role::factory()->create(['name' => 'Clerk role']);
        $clerkRole->permissions()->attach(Permission::firstOrCreate(['name' => 'people.view'])->id);
        $clerk = User::factory()->create(['role_id' => $clerkRole->id, 'name' => 'First Name']);
        $version = fn (): int => (int) User::whereKey($clerk->id)->value('version');

        $this->putJson("/api/v1/users/{$clerk->id}", ['name' => 'Second Name', 'username' => $clerk->username, 'email' => $clerk->email, 'role_id' => $clerkRole->id, 'company_ids' => [], 'status' => true, 'version' => $version()])->assertOk();
        $this->postJson('/api/v1/audit/'.$this->lastEvent('users', 'update', $clerk->id)->id.'/revert', ['field' => 'name'])->assertCreated();
        $this->assertSame('First Name', $clerk->fresh()->name);

        $this->putJson("/api/v1/roles/{$clerkRole->id}", ['name' => 'Clerk role', 'status' => true, 'permissions' => ['people.view', 'people.update'], 'version' => $clerkRole->fresh()->version])->assertOk();
        $this->postJson('/api/v1/audit/'.$this->lastEvent('roles', 'update', $clerkRole->id)->id.'/revert', ['field' => 'permissions'])->assertCreated();
        $this->assertSame(['people.view'], $clerkRole->fresh()->permissions->pluck('name')->all());

        $this->putJson('/api/v1/appearance', ['values' => ['theme_color' => '#123456'], 'version' => 0])->assertOk();
        $appearance = AuditEvent::where('entity', 'appearance')->latest('id')->firstOrFail();
        $this->postJson("/api/v1/audit/{$appearance->id}/revert", ['field' => 'theme_color'])->assertCreated();
        $this->getJson('/api/v1/appearance')->assertOk()->assertJsonMissingPath('data.values.theme_color');

        $rights = ['view' => true, 'create' => true, 'update' => false, 'delete' => false, 'authorize_self' => false, 'input_authorized' => false, 'authorize_others' => false];
        $this->putJson("/api/v1/access/forms/people/users/{$clerk->id}", ['version' => $version(), 'rights' => $rights])->assertOk();
        $this->assertTrue($clerk->fresh()->permits('people.create'));
        $access = $this->lastEvent('user-access', 'update', $clerk->id);
        $this->getJson("/api/v1/audit/{$access->id}")->assertOk()->assertJsonPath('data.revert.whole_only', true);
        $this->postJson("/api/v1/audit/{$access->id}/revert")->assertCreated();
        $this->assertFalse($clerk->fresh()->permits('people.create'));
        $this->assertDatabaseMissing('user_permission_overrides', ['user_id' => $clerk->id]);
    }

    public function test_the_history_can_be_filtered_by_form_and_record(): void
    {
        $this->administrator();
        $first = $this->createRecord('people', $this->personInput());
        $this->createRecord('people', $this->personInput(['name' => 'Other', 'cnic' => '1111111111111']));

        $this->getJson("/api/v1/audit?entity=people&record_id={$first['id']}")->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.record_id', $first['id']);
        $this->assertContains('people', $this->getJson('/api/v1/audit')->json('entities'));
    }
}
