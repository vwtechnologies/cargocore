<?php

namespace Tests\Feature;

use App\Models\AuditEvent;
use App\Models\Person;
use App\Models\Role;
use App\Models\User;
use App\Models\UserPermissionOverride;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Support\Facades\DB;
use Tests\ErpTestCase;

class FormAccessTest extends ErpTestCase
{
    private User $manager;

    private User $clerk;

    /** A manager who may manage users and has full People rights, and a clerk whose role may view and edit people. */
    private function staff(): void
    {
        $this->seed(DatabaseSeeder::class);
        $this->manager = $this->admin(['users.view', 'users.update', 'people.view', 'people.create', 'people.update', 'people.input_authorized', 'people.authorize_others']);
        $this->clerk = $this->operator(['people.view', 'people.update'], 'Clerk');
    }

    /** @return array<string, bool> */
    private function rights(array $allowed): array
    {
        $rights = array_fill_keys(['view', 'create', 'update', 'delete', 'authorize_self', 'input_authorized', 'authorize_others'], false);

        return array_merge($rights, array_fill_keys($allowed, true));
    }

    private function version(): int
    {
        return (int) User::whereKey($this->clerk->id)->value('version');
    }

    private function url(string $module = 'people', ?User $user = null): string
    {
        return "/api/v1/access/forms/{$module}/users/".($user ?? $this->clerk)->id;
    }

    public function test_a_manager_sees_one_users_rights_on_one_form_with_where_each_comes_from(): void
    {
        $this->staff();
        $this->actingAs($this->manager);

        $data = $this->getJson($this->url())->assertOk()->assertJsonPath('data.user.username', $this->clerk->username)->json('data');

        $this->assertSame(['view', 'create', 'update', 'delete', 'authorize_self', 'input_authorized', 'authorize_others'], array_column($data['rights'], 'action'));
        $this->assertSame([true, false, true, false, false, true, false], array_column($data['rights'], 'allowed'));
        $this->assertSame(['role'], array_values(array_unique(array_column($data['rights'], 'source'))));
        $this->assertSame([true, true, true, false, false, true, true], array_column($data['rights'], 'can_grant'));
        $this->assertSame('Can Authorize Self Entry', $data['rights'][4]['label']);
    }

    public function test_a_right_taken_away_inside_the_form_blocks_the_users_next_save_without_logging_them_out(): void
    {
        $this->staff();
        $person = Person::factory()->create(['name' => 'Kept Name']);
        DB::table('sessions')->insert(['id' => 'clerk-session', 'user_id' => $this->clerk->id, 'payload' => '', 'last_activity' => time()]);
        $this->actingAs($this->clerk);
        $this->assertContains('people.update', $this->getJson('/api/v1/session')->assertOk()->json('permissions'));

        $this->actingAs($this->manager)->putJson($this->url(), ['version' => $this->version(), 'rights' => $this->rights(['view'])])
            ->assertOk()->assertJsonPath('data.rights.2.allowed', false)->assertJsonPath('data.rights.2.source', 'user');

        $clerk = User::findOrFail($this->clerk->id);
        $this->actingAs($clerk);
        $this->assertNotContains('people.update', $this->getJson('/api/v1/session')->assertOk()->json('permissions'));
        $this->putJson("/api/v1/people/{$person->id}", ['name' => 'Changed', 'version' => $person->version])->assertForbidden();
        $this->assertSame('Kept Name', $person->fresh()->name);
        $this->assertDatabaseHas('sessions', ['id' => 'clerk-session']);
        $audit = AuditEvent::where(['entity' => 'user-access', 'record_id' => $this->clerk->id])->sole();
        $this->assertSame(['before' => 'Yes', 'after' => 'No'], $audit->changes['Can Edit']);
        $this->assertSame($this->manager->id, $audit->user_id);
    }

    public function test_not_accessible_removes_the_form_and_its_api_while_matching_the_role_clears_the_users_own_setting(): void
    {
        $this->staff();
        $this->actingAs($this->manager)->putJson($this->url(), ['version' => $this->version(), 'rights' => $this->rights([])])->assertOk();

        $this->actingAs(User::findOrFail($this->clerk->id));
        $session = $this->getJson('/api/v1/session')->assertOk();
        $this->assertNotContains('people.view', $session->json('permissions'));
        $this->assertFalse($session->json('entities.people.capabilities.view'));
        $this->getJson('/api/v1/people')->assertForbidden();
        $this->assertSame(3, UserPermissionOverride::where('user_id', $this->clerk->id)->count());

        $this->actingAs($this->manager)->putJson($this->url(), ['version' => $this->version(), 'rights' => $this->rights(['view', 'update', 'input_authorized'])])
            ->assertOk()->assertJsonPath('data.rights.0.source', 'role');
        $this->assertSame(0, UserPermissionOverride::where('user_id', $this->clerk->id)->count());
        $this->actingAs(User::findOrFail($this->clerk->id))->getJson('/api/v1/people')->assertOk();
    }

    public function test_a_right_given_to_one_user_works_for_that_user_only(): void
    {
        $this->staff();
        $other = User::factory()->create(['role_id' => $this->clerk->role_id]);
        $this->actingAs($this->manager)->putJson($this->url(), ['version' => $this->version(), 'rights' => $this->rights(['view', 'create', 'update', 'input_authorized'])])
            ->assertOk()->assertJsonPath('data.rights.1.source', 'user');

        $this->actingAs(User::findOrFail($this->clerk->id))->postJson('/api/v1/people', ['name' => 'Added By Clerk'])->assertCreated();
        $this->actingAs($other)->postJson('/api/v1/people', ['name' => 'Not Allowed'])->assertForbidden();
        $this->assertFalse(Role::findOrFail($this->clerk->role_id)->permissions()->where('name', 'people.create')->exists());
    }

    public function test_managers_cannot_give_rights_they_lack_or_change_themselves_super_admin_or_user_management(): void
    {
        $this->staff();
        $this->actingAs($this->manager);

        $this->putJson($this->url(), ['version' => $this->version(), 'rights' => $this->rights(['view', 'delete'])])->assertForbidden();
        $this->putJson($this->url(), ['version' => $this->version(), 'rights' => $this->rights(['create'])])->assertUnprocessable()->assertJsonValidationErrors('rights');
        $this->putJson($this->url(), ['version' => $this->version(), 'rights' => ['view' => true]])->assertUnprocessable()->assertJsonValidationErrors('rights');
        $this->putJson($this->url(), ['version' => $this->version() - 1, 'rights' => $this->rights(['view'])])->assertConflict();
        $this->getJson($this->url('people', $this->manager))->assertForbidden();
        $this->getJson($this->url('users'))->assertNotFound();
        $this->getJson($this->url('roles'))->assertNotFound();
        $this->getJson($this->url('nothing'))->assertNotFound();
        $super = User::factory()->create(['role_id' => Role::where('name', 'Super Admin')->firstOrFail()->id]);
        $this->getJson($this->url('people', $super))->assertNotFound();
        $senior = $this->operator(['people.view', 'people.delete'], 'Senior');
        $this->getJson($this->url('people', $senior))->assertForbidden();

        $this->actingAs($this->operator(['users.view', 'people.view'], 'Viewer'))->getJson($this->url())->assertForbidden();
        $this->assertSame(0, UserPermissionOverride::where('user_id', '!=', $this->manager->id)->count());
    }

    public function test_a_user_given_extra_rights_drops_out_of_a_junior_managers_reach(): void
    {
        $this->staff();
        $this->administrator();
        $this->putJson($this->url(), ['version' => $this->version(), 'rights' => $this->rights(['view', 'update', 'delete'])])->assertOk();

        $this->actingAs($this->manager);
        $this->getJson($this->url())->assertForbidden();
        $this->assertNotContains($this->clerk->id, array_column($this->getJson('/api/v1/users')->assertOk()->json('data'), 'id'));
    }

    public function test_saving_a_role_keeps_its_users_signed_in(): void
    {
        $this->staff();
        $this->administrator();
        DB::table('sessions')->insert(['id' => 'clerk-session', 'user_id' => $this->clerk->id, 'payload' => '', 'last_activity' => time()]);
        $role = Role::findOrFail($this->clerk->role_id);

        $this->putJson("/api/v1/roles/{$role->id}", ['name' => 'Clerk', 'status' => true, 'permissions' => ['people.view'], 'version' => $role->version])->assertOk();

        $this->assertDatabaseHas('sessions', ['id' => 'clerk-session']);
        $this->actingAs(User::findOrFail($this->clerk->id))->assertNotContains('people.update', $this->getJson('/api/v1/session')->json('permissions'));
    }
}
