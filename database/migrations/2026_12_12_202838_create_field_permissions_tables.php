<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Field rules: a field can be read-only or hidden for a role, and a single user can be given a different rule than
 * their role. A field with no rule is editable.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('role_field_permissions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('role_id')->constrained()->cascadeOnDelete();
            $table->string('entity', 60);
            $table->string('field', 80);
            $table->enum('access', ['read', 'hidden']);
            $table->timestamps();
            $table->unique(['role_id', 'entity', 'field']);
        });

        Schema::create('user_field_permissions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('entity', 60);
            $table->string('field', 80);
            $table->enum('access', ['edit', 'read', 'hidden']);
            $table->timestamps();
            $table->unique(['user_id', 'entity', 'field']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('user_field_permissions');
        Schema::dropIfExists('role_field_permissions');
    }
};
