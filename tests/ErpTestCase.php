<?php

namespace Tests;

use App\Models\Permission;
use App\Models\PersonBankAccount;
use App\Models\Role;
use App\Models\User;
use App\Modules\Shared\EntityRegistry;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\LazilyRefreshDatabase;

abstract class ErpTestCase extends TestCase
{
    use LazilyRefreshDatabase;

    protected function administrator(): User
    {
        $this->seed(DatabaseSeeder::class);
        $user = User::factory()->create(['role_id' => Role::where('name', 'Super Admin')->firstOrFail()->id]);
        $this->actingAs($user);

        return $user;
    }

    /**
     * A user whose role holds the given rights. Like existing roles, a role that can add, edit or delete on a form
     * also inputs authorized there, unless $inputsAuthorized is false.
     */
    protected function operator(array $permissions, string $name = 'Operator', bool $inputsAuthorized = true): User
    {
        if ($inputsAuthorized) {
            $permissions = $this->withInputAuthorized($permissions);
        }
        $role = Role::factory()->create(['name' => $name]);
        foreach ($permissions as $permission) {
            $role->permissions()->attach(Permission::firstOrCreate(['name' => $permission])->id);
        }

        return User::factory()->create(['role_id' => $role->id]);
    }

    /**
     * A user with the Admin role, the only role besides Super Admin that sees form access and authorization. The Admin
     * role is emptied and the given rights are this user's own, so two admins in one test can hold different rights.
     */
    protected function admin(array $permissions, bool $inputsAuthorized = true): User
    {
        $role = Role::where('name', 'Admin')->firstOrFail();
        $role->permissions()->detach();
        $user = User::factory()->create(['role_id' => $role->id]);
        foreach ($inputsAuthorized ? $this->withInputAuthorized($permissions) : $permissions as $permission) {
            $user->permissionOverrides()->create(['permission_id' => Permission::firstOrCreate(['name' => $permission])->id, 'allowed' => true]);
        }

        return $user->fresh();
    }

    /**
     * The rights plus input_authorized on each form where they add, edit or delete.
     *
     * @param  list<string>  $permissions
     * @return list<string>
     */
    private function withInputAuthorized(array $permissions): array
    {
        foreach ($permissions as $permission) {
            [$module, $action] = explode('.', $permission, 2) + [1 => ''];
            if (in_array($action, ['create', 'update', 'delete'], true) && in_array('input_authorized', EntityRegistry::actions($module), true)) {
                $permissions[] = "$module.input_authorized";
            }
        }

        return array_values(array_unique($permissions));
    }

    /**
     * The person a statement for the account is imported for.
     *
     * @return array{person_id: int}
     */
    protected function statementOwner(PersonBankAccount $account): array
    {
        return ['person_id' => (int) $account->person_id];
    }

    protected function createRecord(string $entity, array $data): array
    {
        return $this->postJson('/api/v1/'.$entity, $data)->assertCreated()->json('data');
    }
}
