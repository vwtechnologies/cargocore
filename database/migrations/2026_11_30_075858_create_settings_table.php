<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * System-wide settings (one row per setting group, e.g. "appearance") and the
 * appearance permissions. Only Super Admin has them until a role is granted them.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('settings', function (Blueprint $table) {
            $table->id();
            $table->string('key')->unique();
            $table->json('value');
            $table->unsignedInteger('version')->default(0);
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });
        DB::table('permissions')->insertOrIgnore([['name' => 'appearance.view'], ['name' => 'appearance.update']]);
    }

    public function down(): void
    {
        $permissions = DB::table('permissions')->whereIn('name', ['appearance.view', 'appearance.update'])->pluck('id');
        DB::table('permission_role')->whereIn('permission_id', $permissions)->delete();
        DB::table('permissions')->whereIn('id', $permissions)->delete();
        Schema::dropIfExists('settings');
    }
};
