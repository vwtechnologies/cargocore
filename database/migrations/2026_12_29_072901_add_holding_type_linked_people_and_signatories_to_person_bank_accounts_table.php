<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Bank accounts can be held individually, jointly or by a company / firm: up to two more people are linked
 * from Person Info, and up to three signatories are kept, each with a name, CNIC and type.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('person_bank_accounts', function (Blueprint $table) {
            $table->string('held_as', 30)->nullable()->after('person_id');
            $table->foreignId('second_person_id')->nullable()->after('held_as')->constrained('people');
            $table->foreignId('third_person_id')->nullable()->after('second_person_id')->constrained('people');
            $table->string('authorized_signatory_type', 30)->nullable()->after('authorized_signatory_cnic');
            $table->string('second_signatory_cnic', 13)->nullable()->after('second_signatory_name');
            $table->string('third_signatory_name')->nullable()->after('second_signatory_type');
            $table->string('third_signatory_cnic', 13)->nullable()->after('third_signatory_name');
            $table->string('third_signatory_type', 30)->nullable()->after('third_signatory_cnic');
        });
    }

    public function down(): void
    {
        Schema::table('person_bank_accounts', function (Blueprint $table) {
            $table->dropConstrainedForeignId('second_person_id');
            $table->dropConstrainedForeignId('third_person_id');
            $table->dropColumn(['held_as', 'authorized_signatory_type', 'second_signatory_cnic', 'third_signatory_name', 'third_signatory_cnic', 'third_signatory_type']);
        });
    }
};
