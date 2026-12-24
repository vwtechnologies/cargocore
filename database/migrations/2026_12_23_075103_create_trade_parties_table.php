<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Trade parties: the companies we trade with as exporters, consignees, beneficiaries or clients. A trade party is a
 * company from Companies with its party types; its details, owners and bank accounts are the company's own. Bank
 * accounts get their currency, and people get a passport number so an owner's details are complete. Roles that can work with
 * godowns get the same rights on trade parties, and the Admin role gets every trade party right.
 */
return new class extends Migration
{
    /** @var list<string> */
    private const ACTIONS = ['view', 'create', 'update', 'delete', 'authorize_self', 'input_authorized', 'authorize_others'];

    public function up(): void
    {
        Schema::create('trade_parties', function (Blueprint $table) {
            $table->id();
            $table->string('code', 50)->nullable()->unique();
            $table->foreignId('company_id')->constrained('companies')->restrictOnDelete();
            $table->json('party_types');
            $table->boolean('status')->default(true)->index();
            $table->unsignedInteger('display_sequence')->default(0)->index('trade_parties_display_sequence_index');
            $table->unsignedInteger('version')->default(1);
            $table->timestamps();
            $table->softDeletes();
        });

        Schema::table('person_bank_accounts', function (Blueprint $table) {
            $table->string('currency', 10)->nullable()->after('account_type');
        });

        Schema::table('people', function (Blueprint $table) {
            $table->string('passport_number', 50)->nullable()->after('cnic');
        });

        $names = array_map(fn (string $action): string => "trade-parties.$action", self::ACTIONS);
        DB::table('permissions')->insertOrIgnore(array_map(fn (string $name): array => ['name' => $name], $names));
        $ids = DB::table('permissions')->whereIn('name', $names)->pluck('id', 'name');
        $rows = [];
        foreach (self::ACTIONS as $action) {
            $roles = DB::table('permission_role')->join('permissions', 'permissions.id', '=', 'permission_role.permission_id')
                ->where('permissions.name', "godowns.$action")->pluck('role_id');
            foreach ($roles as $role) {
                $rows[] = ['role_id' => $role, 'permission_id' => $ids["trade-parties.$action"]];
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
        $permissions = DB::table('permissions')->where('name', 'like', 'trade-parties.%')->pluck('id');
        DB::table('user_permission_overrides')->whereIn('permission_id', $permissions)->delete();
        DB::table('permission_role')->whereIn('permission_id', $permissions)->delete();
        DB::table('permissions')->whereIn('id', $permissions)->delete();
        DB::table('role_field_permissions')->where('entity', 'trade-parties')->delete();
        DB::table('user_field_permissions')->where('entity', 'trade-parties')->delete();

        Schema::table('people', function (Blueprint $table) {
            $table->dropColumn('passport_number');
        });
        Schema::table('person_bank_accounts', function (Blueprint $table) {
            $table->dropColumn('currency');
        });
        Schema::dropIfExists('trade_parties');
    }
};
