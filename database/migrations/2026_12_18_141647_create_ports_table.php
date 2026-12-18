<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Ports: a border, sea or air port between two countries, in a city of the first country, with the godown closest
 * to it and the ways goods come through it (by land, air or sea). Roles that can work with godowns get the same
 * rights on ports, and the Admin role gets every port right.
 */
return new class extends Migration
{
    /** @var list<string> */
    private const ACTIONS = ['view', 'create', 'update', 'delete', 'authorize_self', 'input_authorized', 'authorize_others'];

    public function up(): void
    {
        Schema::create('ports', function (Blueprint $table) {
            $table->id();
            $table->string('code', 50)->nullable()->unique();
            $table->string('name')->index();
            $table->foreignId('country_id')->constrained('countries')->restrictOnDelete();
            $table->foreignId('other_country_id')->constrained('countries')->restrictOnDelete();
            $table->foreignId('city_id')->constrained('cities')->restrictOnDelete();
            $table->foreignId('godown_id')->nullable()->constrained('godowns')->restrictOnDelete();
            $table->json('transport_modes');
            $table->boolean('status')->default(true)->index();
            $table->unsignedInteger('version')->default(1);
            $table->timestamps();
            $table->softDeletes();
        });

        $names = array_map(fn (string $action): string => "ports.$action", self::ACTIONS);
        DB::table('permissions')->insertOrIgnore(array_map(fn (string $name): array => ['name' => $name], $names));
        $ids = DB::table('permissions')->whereIn('name', $names)->pluck('id', 'name');
        $rows = [];
        foreach (self::ACTIONS as $action) {
            $roles = DB::table('permission_role')->join('permissions', 'permissions.id', '=', 'permission_role.permission_id')
                ->where('permissions.name', "godowns.$action")->pluck('role_id');
            foreach ($roles as $role) {
                $rows[] = ['role_id' => $role, 'permission_id' => $ids["ports.$action"]];
            }
        }
        $admin = DB::table('roles')->where('name', 'Admin')->value('id');
        if ($admin) {
            foreach ($ids as $permission) {
                $rows[] = ['role_id' => $admin, 'permission_id' => $permission];
            }
        }
        DB::table('permission_role')->insertOrIgnore($rows);
    }

    public function down(): void
    {
        $permissions = DB::table('permissions')->where('name', 'like', 'ports.%')->pluck('id');
        DB::table('user_permission_overrides')->whereIn('permission_id', $permissions)->delete();
        DB::table('permission_role')->whereIn('permission_id', $permissions)->delete();
        DB::table('permissions')->whereIn('id', $permissions)->delete();
        DB::table('role_field_permissions')->where('entity', 'ports')->delete();
        DB::table('user_field_permissions')->where('entity', 'ports')->delete();
        Schema::dropIfExists('ports');
    }
};
