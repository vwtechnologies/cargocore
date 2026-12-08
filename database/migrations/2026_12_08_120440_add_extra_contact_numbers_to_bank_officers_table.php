<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Give each bank officer two more optional phone numbers.
     */
    public function up(): void
    {
        Schema::table('bank_officers', function (Blueprint $table) {
            $table->string('contact_number_2', 50)->nullable()->after('contact_number');
            $table->string('contact_number_3', 50)->nullable()->after('contact_number_2');
        });
    }

    public function down(): void
    {
        Schema::table('bank_officers', function (Blueprint $table) {
            $table->dropColumn(['contact_number_2', 'contact_number_3']);
        });
    }
};
