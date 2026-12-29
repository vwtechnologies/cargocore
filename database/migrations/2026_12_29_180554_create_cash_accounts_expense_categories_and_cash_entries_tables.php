<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Cash in Hand, kept apart from the banks. A cash account (such as "Pindi Cash") belongs to one company and holds
 * one currency. Cash entries move its money: office expenses, amanat given to a person, returned or spent by them,
 * bank withdrawals and deposits, and transfers between cash accounts. Expenses name a category. Roles that can work
 * with ledgers get the same rights on cash, and the Admin role gets every cash right.
 */
return new class extends Migration
{
    /** @var list<string> */
    private const ACTIONS = ['view', 'create', 'update', 'delete', 'authorize_self', 'input_authorized', 'authorize_others'];

    /** @var list<string> */
    private const MODULES = ['cash-accounts', 'cash-entries'];

    /** @var list<string> */
    private const CATEGORIES = ['Petrol / Fuel', 'Food', 'Travel', 'Office Expense', 'Utility Bills', 'Repair & Maintenance', 'Salary / Wages', 'Clearing / Port Charges', 'Other'];

    public function up(): void
    {
        Schema::create('cash_accounts', function (Blueprint $table) {
            $table->id();
            $table->string('code', 50)->nullable()->unique();
            $table->string('name')->index();
            $table->foreignId('company_id')->constrained('companies')->restrictOnDelete();
            $table->foreignId('city_id')->nullable()->constrained('cities')->restrictOnDelete();
            $table->string('currency', 10)->default('PKR');
            $table->decimal('opening_balance', 19, 2)->default(0);
            $table->text('notes')->nullable();
            $table->unsignedInteger('display_sequence')->default(0)->index();
            $table->boolean('status')->default(true)->index();
            $table->unsignedInteger('version')->default(1);
            $table->timestamps();
            $table->softDeletes();
        });

        Schema::create('expense_categories', function (Blueprint $table) {
            $table->id();
            $table->string('code', 50)->nullable()->unique();
            $table->string('name')->unique();
            $table->boolean('status')->default(true)->index();
            $table->unsignedInteger('version')->default(1);
            $table->timestamps();
            $table->softDeletes();
        });

        Schema::create('cash_entries', function (Blueprint $table) {
            $table->id();
            $table->string('code', 50)->nullable()->unique();
            $table->date('entry_date')->index();
            $table->string('type', 40)->index();
            $table->foreignId('cash_account_id')->constrained('cash_accounts')->restrictOnDelete();
            $table->foreignId('to_cash_account_id')->nullable()->constrained('cash_accounts')->restrictOnDelete();
            $table->foreignId('person_id')->nullable()->constrained('people')->restrictOnDelete();
            $table->foreignId('person_bank_account_id')->nullable()->constrained('person_bank_accounts')->restrictOnDelete();
            $table->foreignId('expense_category_id')->nullable()->constrained('expense_categories')->restrictOnDelete();
            $table->decimal('amount', 19, 2);
            $table->decimal('to_amount', 19, 2)->nullable();
            $table->text('notes')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->boolean('status')->default(true);
            $table->unsignedInteger('version')->default(1);
            $table->timestamps();
            $table->softDeletes();
        });

        DB::table('expense_categories')->insertOrIgnore(array_map(fn (string $name): array => ['name' => $name, 'created_at' => now(), 'updated_at' => now()], self::CATEGORIES));
        DB::statement("UPDATE `expense_categories` SET `code` = CONCAT('EXC-', LPAD(`id`, 6, '0')) WHERE `code` IS NULL");

        $admin = DB::table('roles')->where('name', 'Admin')->value('id');
        foreach (self::MODULES as $module) {
            $names = array_map(fn (string $action): string => "$module.$action", self::ACTIONS);
            DB::table('permissions')->insertOrIgnore(array_map(fn (string $name): array => ['name' => $name], $names));
            $ids = DB::table('permissions')->whereIn('name', $names)->pluck('id', 'name');
            $rows = [];
            foreach (self::ACTIONS as $action) {
                $roles = DB::table('permission_role')->join('permissions', 'permissions.id', '=', 'permission_role.permission_id')
                    ->where('permissions.name', "ledgers.$action")->pluck('role_id');
                foreach ($roles as $role) {
                    $rows[] = ['role_id' => $role, 'permission_id' => $ids["$module.$action"]];
                }
            }
            if ($admin) {
                foreach ($ids as $permission) {
                    $rows[] = ['role_id' => $admin, 'permission_id' => $permission];
                }
            }
            DB::table('permission_role')->insertOrIgnore($rows);
        }
    }

    public function down(): void
    {
        foreach (self::MODULES as $module) {
            $permissions = DB::table('permissions')->where('name', 'like', "$module.%")->pluck('id');
            DB::table('user_permission_overrides')->whereIn('permission_id', $permissions)->delete();
            DB::table('permission_role')->whereIn('permission_id', $permissions)->delete();
            DB::table('permissions')->whereIn('id', $permissions)->delete();
        }
        DB::table('role_field_permissions')->whereIn('entity', [...self::MODULES, 'expense-categories'])->delete();
        DB::table('user_field_permissions')->whereIn('entity', [...self::MODULES, 'expense-categories'])->delete();
        Schema::dropIfExists('cash_entries');
        Schema::dropIfExists('expense_categories');
        Schema::dropIfExists('cash_accounts');
    }
};
