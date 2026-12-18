<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Cheques the company receives from parties or issues to them. A cheque is only a record until it clears; clearing
 * posts it to the party's khata as a ledger entry. Roles that can work with ledgers get the same rights on cheques,
 * and the Admin role gets every cheque right.
 */
return new class extends Migration
{
    /** @var list<string> */
    private const ACTIONS = ['view', 'create', 'update', 'delete', 'authorize_self', 'input_authorized', 'authorize_others'];

    public function up(): void
    {
        Schema::create('cheques', function (Blueprint $table) {
            $table->id();
            $table->string('code', 30)->nullable()->unique();
            $table->string('direction', 20);
            $table->foreignId('country_id')->constrained('countries')->restrictOnDelete();
            $table->foreignId('bank_id')->constrained('banks')->restrictOnDelete();
            $table->foreignId('bank_branch_id')->nullable()->constrained('bank_branches')->restrictOnDelete();
            $table->foreignId('person_bank_account_id')->nullable()->constrained('person_bank_accounts')->restrictOnDelete();
            $table->string('account_title')->nullable();
            $table->string('account_number', 100)->nullable();
            $table->string('cheque_number', 50);
            $table->decimal('amount', 19, 2);
            $table->date('cheque_date');
            $table->string('crossing', 20)->default('Crossed');
            $table->string('clearing_type', 20)->nullable();
            $table->foreignId('party_person_id')->constrained('people')->restrictOnDelete();
            $table->foreignId('person_classification_id')->constrained('person_classifications')->restrictOnDelete();
            $table->date('received_on')->nullable();
            $table->foreignId('deposit_account_id')->nullable()->constrained('person_bank_accounts')->restrictOnDelete();
            $table->string('description', 5000)->nullable();
            $table->string('stage', 20)->default('in_hand')->index();
            $table->date('stage_date')->nullable();
            $table->string('stage_note', 1000)->nullable();
            $table->date('deposited_on')->nullable();
            $table->date('cleared_on')->nullable();
            $table->foreignId('ledger_voucher_id')->nullable()->constrained('ledger_vouchers')->nullOnDelete();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->boolean('status')->default(true)->index();
            $table->unsignedInteger('version')->default(1);
            $table->timestamps();
            $table->softDeletes();
            $table->index(['bank_id', 'account_number', 'cheque_number']);
            $table->index(['stage', 'cheque_date']);
            $table->index(['party_person_id', 'cheque_date']);
        });

        $names = array_map(fn (string $action): string => "cheques.$action", self::ACTIONS);
        DB::table('permissions')->insertOrIgnore(array_map(fn (string $name): array => ['name' => $name], $names));
        $ids = DB::table('permissions')->whereIn('name', $names)->pluck('id', 'name');
        $rows = [];
        foreach (self::ACTIONS as $action) {
            $roles = DB::table('permission_role')->join('permissions', 'permissions.id', '=', 'permission_role.permission_id')
                ->where('permissions.name', "ledgers.$action")->pluck('role_id');
            foreach ($roles as $role) {
                $rows[] = ['role_id' => $role, 'permission_id' => $ids["cheques.$action"]];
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
        $permissions = DB::table('permissions')->where('name', 'like', 'cheques.%')->pluck('id');
        DB::table('user_permission_overrides')->whereIn('permission_id', $permissions)->delete();
        DB::table('permission_role')->whereIn('permission_id', $permissions)->delete();
        DB::table('permissions')->whereIn('id', $permissions)->delete();
        DB::table('role_field_permissions')->where('entity', 'cheques')->delete();
        DB::table('user_field_permissions')->where('entity', 'cheques')->delete();
        Schema::dropIfExists('cheques');
    }
};
