<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Adds the three authorization rights to every form, the missing ledger rights and the audit rights,
 * plus per-user overrides of a role's permissions. Existing roles keep working as before:
 * - any role that could add, edit or delete in a form gets "Can Input Authorized" there;
 * - roles that could open ledgers get ledgers.view, and roles that could add entries get ledgers.update;
 * - the Admin role gets every new right on the forms it can open, and all ledger rights.
 */
return new class extends Migration
{
    /** @var list<string> */
    private const FORMS = ['companies', 'geography', 'banks', 'employee-types', 'business-types', 'markas', 'items', 'godowns', 'people', 'person-accounts', 'associations', 'employee-details', 'documents', 'users', 'appearance', 'bank-statements', 'ledgers'];

    /** @var list<string> */
    private const AUTHORIZATION_ACTIONS = ['authorize_self', 'input_authorized', 'authorize_others'];

    /** @return list<string> */
    private function permissions(): array
    {
        $names = ['ledgers.view', 'ledgers.update', 'ledgers.delete', 'audit.sensitive', 'audit.revert'];
        foreach (self::FORMS as $form) {
            foreach (self::AUTHORIZATION_ACTIONS as $action) {
                $names[] = "$form.$action";
            }
        }

        return $names;
    }

    public function up(): void
    {
        Schema::create('user_permission_overrides', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('permission_id')->constrained()->cascadeOnDelete();
            $table->boolean('allowed');
            $table->timestamps();
            $table->unique(['user_id', 'permission_id']);
        });

        DB::table('permissions')->insertOrIgnore(array_map(fn (string $name): array => ['name' => $name], $this->permissions()));
        $ids = DB::table('permissions')->pluck('id', 'name');
        $grant = function (string $permission, array $whenRoleHas) use ($ids): void {
            $roles = DB::table('permission_role')->whereIn('permission_id', $ids->only($whenRoleHas)->values())->distinct()->pluck('role_id');
            DB::table('permission_role')->insertOrIgnore($roles->map(fn (int $role): array => ['role_id' => $role, 'permission_id' => $ids[$permission]])->all());
        };
        foreach (self::FORMS as $form) {
            $grant("$form.input_authorized", ["$form.create", "$form.update", "$form.delete"]);
        }
        $grant('ledgers.view', ['associations.view', 'ledgers.create']);
        $grant('ledgers.update', ['ledgers.create']);
        $admin = DB::table('roles')->where('name', 'Admin')->value('id');
        if ($admin) {
            $adminViews = DB::table('permission_role')->join('permissions', 'permissions.id', '=', 'permission_role.permission_id')
                ->where('role_id', $admin)->where('name', 'like', '%.view')->pluck('name')->map(fn (string $name): string => substr($name, 0, -5))->all();
            $adminRights = array_filter($this->permissions(), fn (string $name): bool => in_array(strtok($name, '.'), [...$adminViews, 'ledgers'], true));
            DB::table('permission_role')->insertOrIgnore($ids->only($adminRights)->map(fn (int $permission): array => ['role_id' => $admin, 'permission_id' => $permission])->values()->all());
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('user_permission_overrides');
        $permissions = DB::table('permissions')->whereIn('name', $this->permissions())->pluck('id');
        DB::table('permission_role')->whereIn('permission_id', $permissions)->delete();
        DB::table('permissions')->whereIn('id', $permissions)->delete();
    }
};
