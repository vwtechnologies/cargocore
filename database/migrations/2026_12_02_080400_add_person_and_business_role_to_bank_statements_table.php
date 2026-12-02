<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Records which person and which of that person's business roles a bank statement was imported for,
 * so ledgers can later be kept per person and per business role. Statements imported before this are left empty.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('bank_statements', function (Blueprint $table) {
            $table->foreignId('person_id')->nullable()->after('person_bank_account_id')->constrained('people')->restrictOnDelete();
            $table->foreignId('person_classification_id')->nullable()->after('person_id')->constrained('person_classifications')->restrictOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('bank_statements', function (Blueprint $table) {
            $table->dropConstrainedForeignId('person_classification_id');
            $table->dropConstrainedForeignId('person_id');
        });
    }
};
