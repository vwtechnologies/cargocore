<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * The "Same bank" clearing type is now called "Online": the money moves the same day because the cheque's bank is
 * also the bank of one of our accounts.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::table('cheques')->where('clearing_type', 'Same bank')->update(['clearing_type' => 'Online']);
    }

    public function down(): void
    {
        DB::table('cheques')->where('clearing_type', 'Online')->update(['clearing_type' => 'Same bank']);
    }
};
