<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A transfer between two bank accounts of the same holder posts two rows to the holder's khata: one paid out of the
 * first account and one received into the second. The received row points at the paid-out row, so the two stay
 * together as one transfer.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('ledger_entries', function (Blueprint $table) {
            $table->foreignId('transfer_entry_id')->nullable()->after('ledger_voucher_id')->constrained('ledger_entries')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('ledger_entries', function (Blueprint $table) {
            $table->dropConstrainedForeignId('transfer_entry_id');
        });
    }
};
