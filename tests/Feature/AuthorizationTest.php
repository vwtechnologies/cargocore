<?php

namespace Tests\Feature;

use App\Models\AuditEvent;
use App\Models\Document;
use App\Models\Item;
use App\Models\PendingChange;
use App\Models\Permission;
use App\Models\Person;
use App\Models\User;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\ErpTestCase;

class AuthorizationTest extends ErpTestCase
{
    private User $inputter;

    private User $authorizer;

    /**
     * An inputter whose Items saves need authorization, and an Admin who authorizes other people's Items changes.
     * An inputter who authorizes their own changes is an Admin too, since only Admins see authorization.
     */
    private function staff(array $inputterExtra = [], array $authorizerExtra = [], bool $inputterIsAdmin = false): void
    {
        $this->seed(DatabaseSeeder::class);
        $this->authorizer = $this->admin(['items.view', 'items.create', 'items.update', 'items.authorize_others', ...$authorizerExtra]);
        $inputterRights = ['items.view', 'items.create', 'items.update', 'items.delete', ...$inputterExtra];
        $this->inputter = $inputterIsAdmin
            ? $this->admin($inputterRights, inputsAuthorized: false)
            : $this->operator($inputterRights, 'Inputter', inputsAuthorized: false);
    }

    private function item(string $name = 'RICE'): Item
    {
        return Item::factory()->create(['name' => $name])->refresh();
    }

    public function test_a_save_without_input_authorized_is_held_and_applies_only_once_authorized(): void
    {
        $this->staff();

        $response = $this->actingAs($this->inputter)->postJson('/api/v1/items', ['name' => 'Cotton Bales', 'description' => 'Raw cotton'])
            ->assertStatus(202)->assertJsonPath('pending_change.status', 'pending')->assertJsonPath('pending_change.module', 'items');
        $this->assertDatabaseMissing('items', ['name' => 'Cotton Bales']);
        $this->assertDatabaseMissing('audit_events', ['entity' => 'items', 'action' => 'create']);
        $id = $response->json('pending_change.id');
        $fields = collect($response->json('pending_change.items.0.fields'))->keyBy('key');
        $this->assertSame(['Item name', null, 'Cotton Bales'], [$fields['name']['label'], $fields['name']['before'], $fields['name']['after']]);

        $this->actingAs($this->inputter)->getJson('/api/v1/session')->assertJsonPath('my_pending_changes', 0)->assertJsonPath('pending_authorizations', 0)
            ->assertJsonPath('is_administrator', false)->assertJsonPath('can_authorize', false);
        $this->getJson('/api/v1/pending-changes?scope=mine')->assertForbidden();
        $this->actingAs($this->authorizer)->getJson('/api/v1/session')->assertJsonPath('pending_authorizations', 1);
        $this->getJson('/api/v1/pending-changes')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.can_decide', true);

        $this->postJson("/api/v1/pending-changes/$id/authorize")->assertOk()->assertJsonPath('data.status', 'authorized')->assertJsonPath('data.authorizer.id', $this->authorizer->id);

        $item = Item::where('name', 'Cotton Bales')->firstOrFail();
        $event = AuditEvent::where(['entity' => 'items', 'action' => 'create', 'record_id' => $item->id])->firstOrFail();
        $this->assertSame([$this->inputter->id, $this->authorizer->id, $id], [$event->user_id, $event->authorized_by, $event->pending_change_id]);
        $this->assertDatabaseHas('audit_events', ['entity' => 'pending-changes', 'action' => 'authorize', 'record_id' => $id, 'user_id' => $this->authorizer->id]);
        $this->getJson('/api/v1/pending-changes')->assertJsonCount(0, 'data');
        $this->postJson("/api/v1/pending-changes/$id/authorize")->assertStatus(409);
    }

    public function test_a_rejected_change_leaves_nothing_changed_and_tells_the_inputter_why(): void
    {
        $this->staff();
        $item = $this->item();

        $id = $this->actingAs($this->inputter)->putJson("/api/v1/items/{$item->id}", ['name' => 'Basmati Rice', 'version' => $item->version])
            ->assertStatus(202)->json('pending_change.id');
        $this->assertSame('RICE', $item->fresh()->name);

        $this->actingAs($this->authorizer)->postJson("/api/v1/pending-changes/$id/reject")->assertUnprocessable()->assertJsonValidationErrors('note');
        $this->postJson("/api/v1/pending-changes/$id/reject", ['note' => 'Use the full grade name'])->assertOk()->assertJsonPath('data.status', 'rejected');

        $this->assertSame('RICE', $item->fresh()->name);
        $this->assertDatabaseHas('pending_changes', ['id' => $id, 'status' => 'rejected', 'decision_note' => 'Use the full grade name']);
        $this->assertDatabaseHas('audit_events', ['entity' => 'pending-changes', 'action' => 'reject', 'record_id' => $id]);
    }

    public function test_a_record_with_a_waiting_change_is_locked_until_it_is_decided_or_withdrawn(): void
    {
        $this->staff();
        $item = $this->item();
        $id = $this->actingAs($this->inputter)->putJson("/api/v1/items/{$item->id}", ['name' => 'Basmati Rice', 'version' => $item->version])->json('pending_change.id');

        $this->actingAs($this->authorizer)->putJson("/api/v1/items/{$item->id}", ['name' => 'Sella Rice', 'version' => $item->version])
            ->assertStatus(409)->assertJsonPath('pending_change_id', $id);
        $this->actingAs($this->inputter)->deleteJson("/api/v1/items/{$item->id}", ['version' => $item->version])->assertStatus(409);
        $this->actingAs($this->authorizer)->getJson("/api/v1/pending-changes?scope=record&entity=items&record_id={$item->id}")
            ->assertJsonPath('data.id', $id)->assertJsonPath('data.can_decide', true)->assertJsonPath('data.can_withdraw', false);

        $this->postJson("/api/v1/pending-changes/$id/withdraw")->assertForbidden();
        $this->actingAs($this->inputter)->postJson("/api/v1/pending-changes/$id/withdraw")->assertNotFound();
        $this->actingAs($this->authorizer)->postJson("/api/v1/pending-changes/$id/reject", ['note' => 'Entered twice'])->assertOk()->assertJsonPath('data.status', 'rejected');

        $this->actingAs($this->authorizer)->putJson("/api/v1/items/{$item->id}", ['name' => 'Sella Rice', 'version' => $item->version])->assertOk();
        $this->assertSame('Sella Rice', $item->fresh()->name);
    }

    public function test_a_change_is_marked_out_of_date_when_the_inputter_lost_the_right_before_it_was_authorized(): void
    {
        $this->staff();
        $item = $this->item();
        $id = $this->actingAs($this->inputter)->putJson("/api/v1/items/{$item->id}", ['name' => 'Basmati Rice', 'version' => $item->version])->json('pending_change.id');
        $this->inputter->role->permissions()->detach(Permission::where('name', 'items.update')->value('id'));

        $this->actingAs($this->authorizer)->postJson("/api/v1/pending-changes/$id/authorize")
            ->assertStatus(409)->assertJsonPath('data.status', 'stale')->assertJsonPath('message', fn (string $message): bool => str_contains($message, 'enter it again'));

        $this->assertSame('RICE', $item->fresh()->name);
        $this->assertDatabaseMissing('audit_events', ['entity' => 'items', 'action' => 'update', 'record_id' => $item->id]);
        $this->assertDatabaseHas('audit_events', ['entity' => 'pending-changes', 'action' => 'authorize_failed', 'record_id' => $id]);
        $this->actingAs($this->inputter->fresh())->putJson("/api/v1/items/{$item->id}", ['name' => 'Sella Rice', 'version' => $item->version])->assertForbidden();
    }

    public function test_authorizing_your_own_change_needs_the_self_right_and_someone_elses_needs_the_others_right(): void
    {
        $this->staff(inputterExtra: ['items.authorize_self'], inputterIsAdmin: true);
        $self = $this->actingAs($this->inputter)->postJson('/api/v1/items', ['name' => 'Wheat'])->json('pending_change.id');
        $other = PendingChange::factory()->create(['inputter_id' => $this->authorizer->id])->id;

        $this->getJson('/api/v1/pending-changes')->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $self);
        $this->postJson("/api/v1/pending-changes/$other/authorize")->assertNotFound();
        $this->postJson("/api/v1/pending-changes/$self/authorize")->assertOk();
        $this->assertDatabaseHas('items', ['name' => 'WHEAT']);

        $own = $this->actingAs($this->authorizer)->postJson('/api/v1/items', ['name' => 'Maize']);
        $own->assertCreated();
        $this->assertSame($this->authorizer->id, AuditEvent::where(['entity' => 'items', 'action' => 'create', 'record_id' => $own->json('data.id')])->value('authorized_by'));

        $held = PendingChange::factory()->create(['inputter_id' => $this->authorizer->id]);
        $this->getJson('/api/v1/pending-changes')->assertJsonMissing(['id' => $held->id]);
        $this->postJson("/api/v1/pending-changes/{$held->id}/authorize")->assertForbidden()->assertJsonPath('message', 'You can\'t authorize your own changes on this form.');
    }

    public function test_held_uploads_wait_outside_the_records_files_and_are_kept_once_authorized(): void
    {
        Storage::fake('local');
        $this->seed(DatabaseSeeder::class);
        $inputter = $this->operator(['people.view', 'documents.view', 'documents.create'], 'Inputter', inputsAuthorized: false);
        $authorizer = $this->admin(['people.view', 'documents.view', 'documents.authorize_others']);
        $person = Person::factory()->create();

        $id = $this->actingAs($inputter)->postJson("/api/v1/people/{$person->id}/documents", ['kind' => 'profile', 'file' => UploadedFile::fake()->image('photo.jpg', 40, 40)])
            ->assertStatus(202)->assertJsonPath('pending_change.files.0.name', 'photo.jpg')->json('pending_change.id');
        $this->assertSame(0, Document::count());
        $this->assertSame([], Storage::disk('local')->allFiles('people'));
        $this->assertCount(1, Storage::disk('local')->allFiles('pending-changes'));

        $this->actingAs($authorizer)->postJson("/api/v1/pending-changes/$id/authorize")->assertOk();

        $document = Document::firstOrFail();
        Storage::disk('local')->assertExists($document->path);
        $this->assertSame('image/png', $document->mime_type);
        $this->assertSame([], Storage::disk('local')->allFiles('pending-changes'));
        $this->assertSame($inputter->id, AuditEvent::where(['entity' => 'documents', 'action' => 'upload'])->value('user_id'));
    }

    public function test_authorizers_see_sensitive_values_only_with_the_sensitive_right(): void
    {
        $this->seed(DatabaseSeeder::class);
        $inputter = $this->operator(['people.view', 'people.create'], 'Inputter', inputsAuthorized: false);
        $authorizer = $this->admin(['people.view', 'people.authorize_others']);

        $id = $this->actingAs($inputter)->postJson('/api/v1/people', ['name' => 'Nasir Khan', 'cnic' => '1234512345671'])->assertStatus(202)->json('pending_change.id');

        $fields = collect($this->actingAs($authorizer)->getJson("/api/v1/pending-changes/$id")->assertOk()->json('data.items.0.fields'))->keyBy('key');
        $this->assertSame(['[hidden]', 'Nasir Khan'], [$fields['cnic']['after'], $fields['name']['after']]);
        $this->assertNotSame('1234512345671', PendingChange::whereKey($id)->toBase()->value('payload'));

        $this->postJson("/api/v1/pending-changes/$id/authorize")->assertOk();
        $this->assertDatabaseHas('people', ['name' => 'Nasir Khan', 'cnic' => '1234512345671']);
    }

    public function test_people_who_can_neither_make_nor_decide_a_change_cannot_see_it(): void
    {
        $this->staff();
        $id = $this->actingAs($this->inputter)->postJson('/api/v1/items', ['name' => 'Wheat'])->json('pending_change.id');
        $viewer = $this->operator(['items.view'], 'Viewer');

        $this->actingAs($viewer)->getJson("/api/v1/pending-changes/$id")->assertNotFound();
        $this->getJson('/api/v1/pending-changes')->assertForbidden();
        $this->postJson("/api/v1/pending-changes/$id/reject", ['note' => 'No'])->assertNotFound();
    }

    public function test_only_admins_see_authorization_and_form_access_even_with_the_rights(): void
    {
        $this->staff();
        $id = $this->actingAs($this->inputter)->postJson('/api/v1/items', ['name' => 'Wheat'])->json('pending_change.id');
        $clerk = $this->operator(['items.view', 'items.authorize_others', 'users.view', 'users.update'], 'Senior Clerk');

        $this->actingAs($clerk)->getJson('/api/v1/session')->assertJsonPath('is_administrator', false)->assertJsonPath('can_authorize', false)
            ->assertJsonPath('pending_authorizations', 0)->assertJsonPath('managed_forms', []);
        $this->getJson('/api/v1/pending-changes')->assertForbidden();
        $this->getJson("/api/v1/pending-changes/$id")->assertNotFound();
        $this->postJson("/api/v1/pending-changes/$id/authorize")->assertNotFound();
        $this->getJson("/api/v1/access/forms/items/users/{$this->inputter->id}")->assertForbidden();
        $this->assertDatabaseMissing('items', ['name' => 'WHEAT']);

        $this->actingAs($this->authorizer)->getJson('/api/v1/session')->assertJsonPath('is_administrator', true)->assertJsonPath('can_authorize', true);
    }
}
