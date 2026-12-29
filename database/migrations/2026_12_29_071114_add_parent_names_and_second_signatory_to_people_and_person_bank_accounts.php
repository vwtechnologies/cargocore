<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Adds the mother's name to people, and the holder's father and mother names plus a second
 * signatory (name and type) to bank accounts.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('people', function (Blueprint $table) {
            $table->string('mother_name')->nullable()->after('father_husband_name');
        });
        Schema::table('person_bank_accounts', function (Blueprint $table) {
            $table->string('father_name')->nullable()->after('account_holder_cnic');
            $table->string('mother_name')->nullable()->after('father_name');
            $table->string('second_signatory_name')->nullable()->after('authorized_signatory_cnic');
            $table->string('second_signatory_type', 30)->nullable()->after('second_signatory_name');
        });
    }

    public function down(): void
    {
        Schema::table('person_bank_accounts', function (Blueprint $table) {
            $table->dropColumn(['father_name', 'mother_name', 'second_signatory_name', 'second_signatory_type']);
        });
        Schema::table('people', function (Blueprint $table) {
            $table->dropColumn('mother_name');
        });
    }
};
