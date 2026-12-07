<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Whether a ledger entry is money the person received (a credit) or money the person sent (a debit). Entries
 * already saved were all received, so they become credits.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('ledger_entries', function (Blueprint $table) {
            $table->string('entry_type', 10)->default('credit')->after('entry_date');
            $table->index(['person_classification_id', 'entry_type']);
        });
    }

    public function down(): void
    {
        Schema::table('ledger_entries', function (Blueprint $table) {
            $table->dropIndex(['person_classification_id', 'entry_type']);
            $table->dropColumn('entry_type');
        });
    }
};
