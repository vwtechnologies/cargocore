<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Keeps every time a received cheque was taken to the bank: the date, our account, and whether the bank took it or why
 * it was refused. Kept on the cheque like its split, so its history, version check and maker-checker cover them.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('cheques', function (Blueprint $table) {
            $table->json('presentations')->nullable()->after('split');
        });
    }

    public function down(): void
    {
        Schema::table('cheques', function (Blueprint $table) {
            $table->dropColumn('presentations');
        });
    }
};
