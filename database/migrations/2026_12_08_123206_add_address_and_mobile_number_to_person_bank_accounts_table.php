<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Records the address and mobile number registered with the bank for each account, which can differ from the
     * owner's other contact details.
     */
    public function up(): void
    {
        Schema::table('person_bank_accounts', function (Blueprint $table) {
            $table->text('address')->nullable()->after('authorized_signatory_cnic');
            $table->string('mobile_number', 50)->nullable()->after('address');
        });
    }

    public function down(): void
    {
        Schema::table('person_bank_accounts', function (Blueprint $table) {
            $table->dropColumn(['address', 'mobile_number']);
        });
    }
};
