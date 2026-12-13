<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Links a revert in the audit history to the change it undid, so the history shows what each revert reversed.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('audit_events', function (Blueprint $table) {
            $table->foreignId('reverted_from_id')->nullable()->after('changes')->constrained('audit_events')->restrictOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('audit_events', function (Blueprint $table) {
            $table->dropConstrainedForeignId('reverted_from_id');
        });
    }
};
