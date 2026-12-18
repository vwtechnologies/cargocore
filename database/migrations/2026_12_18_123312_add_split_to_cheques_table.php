<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Lets one cheque be shared between several parties' khatas. The split lines are kept on the cheque, so its history,
 * version check and maker-checker cover them, and the khata of the person who handed the cheque over becomes optional.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('cheques', function (Blueprint $table) {
            $table->json('split')->nullable()->after('person_classification_id');
            $table->unsignedBigInteger('person_classification_id')->nullable()->change();
        });
    }

    public function down(): void
    {
        Schema::table('cheques', function (Blueprint $table) {
            $table->dropColumn('split');
            $table->unsignedBigInteger('person_classification_id')->nullable(false)->change();
        });
    }
};
