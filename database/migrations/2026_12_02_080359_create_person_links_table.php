<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Links a person to other existing parties, so the person shows as "Nasir (Bilal, Ijaz)".
 * A link points one way: the person's links are listed after the person's own name.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('person_links', function (Blueprint $table) {
            $table->id();
            $table->foreignId('person_id')->constrained('people')->cascadeOnDelete();
            $table->foreignId('linked_person_id')->constrained('people')->cascadeOnDelete();
            $table->timestamps();
            $table->unique(['person_id', 'linked_person_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('person_links');
    }
};
