<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Bank accounts keep the NTN that was given to the bank, and whether any one signatory can sign or all of them must.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('person_bank_accounts', function (Blueprint $table) {
            $table->string('account_ntn', 50)->nullable()->after('account_holder_cnic');
            $table->string('signing_rule', 40)->nullable()->after('third_signatory_type');
        });
    }

    public function down(): void
    {
        Schema::table('person_bank_accounts', function (Blueprint $table) {
            $table->dropColumn(['account_ntn', 'signing_rule']);
        });
    }
};
