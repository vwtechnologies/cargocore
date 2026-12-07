<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Items (a code given by the system, a name and a description) and godowns (warehouses in a city, with an address,
 * linked to the companies and sub-companies that use them). Super Admin and Admin get full access to both.
 */
return new class extends Migration
{
    /** @var list<string> */
    private const PERMISSIONS = [
        'items.view', 'items.create', 'items.update', 'items.delete',
        'godowns.view', 'godowns.create', 'godowns.update', 'godowns.delete',
    ];

    public function up(): void
    {
        Schema::create('items', function (Blueprint $table) {
            $this->record($table);
            $table->string('name')->index();
            $table->text('description')->nullable();
        });
        Schema::create('godowns', function (Blueprint $table) {
            $this->record($table);
            $table->string('name')->index();
            $table->foreignId('city_id')->constrained('cities')->restrictOnDelete();
            $table->text('address')->nullable();
        });
        Schema::create('company_godown', function (Blueprint $table) {
            $table->foreignId('godown_id')->constrained('godowns')->cascadeOnDelete();
            $table->foreignId('company_id')->constrained('companies')->restrictOnDelete();
            $table->timestamps();
            $table->primary(['godown_id', 'company_id']);
        });
        Schema::create('godown_sub_company', function (Blueprint $table) {
            $table->foreignId('godown_id')->constrained('godowns')->cascadeOnDelete();
            $table->foreignId('sub_company_id')->constrained('sub_companies')->restrictOnDelete();
            $table->timestamps();
            $table->primary(['godown_id', 'sub_company_id']);
        });

        DB::table('permissions')->insertOrIgnore(array_map(fn (string $name): array => ['name' => $name], self::PERMISSIONS));
        $admin = DB::table('roles')->where('name', 'Admin')->value('id');
        if ($admin) {
            DB::table('permission_role')->insertOrIgnore(DB::table('permissions')->whereIn('name', self::PERMISSIONS)->pluck('id')
                ->map(fn (int $permission): array => ['permission_id' => $permission, 'role_id' => $admin])->all());
        }
    }

    public function down(): void
    {
        $permissions = DB::table('permissions')->whereIn('name', self::PERMISSIONS)->pluck('id');
        DB::table('permission_role')->whereIn('permission_id', $permissions)->delete();
        DB::table('permissions')->whereIn('id', $permissions)->delete();
        Schema::dropIfExists('godown_sub_company');
        Schema::dropIfExists('company_godown');
        Schema::dropIfExists('godowns');
        Schema::dropIfExists('items');
    }

    /** The columns every master record has: a system code, status, version and timestamps. */
    private function record(Blueprint $table): void
    {
        $table->id();
        $table->string('code', 50)->nullable()->unique();
        $table->boolean('status')->default(true)->index();
        $table->unsignedInteger('version')->default(1);
        $table->timestamps();
        $table->softDeletes();
    }
};
