<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Brings bank statements and ledgers together.
 *
 * - A voucher groups the lines saved together on the payment entry form, so a payment can be split across parties,
 *   accounts (khatas) or banks and later reopened and split again without deleting anything.
 * - Each ledger entry's `person_bank_account_id` is now the bank the money went through (the statement side).
 *   The party's own account, which that column held until now, moves to `party_bank_account_id`.
 * - Entries link to the statement lines they account for, on the bank side and on the party's side.
 * - The other person on an entry is the bank account's owner, so it is empty for cash entries.
 * - Statements count the rows skipped because they were already imported.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('ledger_vouchers', function (Blueprint $table) {
            $table->id();
            $table->date('entry_date')->index();
            $table->string('direction', 10);
            $table->boolean('combine_bank')->default(false);
            $table->boolean('combine_party')->default(false);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->boolean('status')->default(true)->index();
            $table->unsignedInteger('version')->default(1);
            $table->timestamps();
            $table->softDeletes();
        });

        Schema::table('ledger_entries', function (Blueprint $table) {
            $table->foreignId('ledger_voucher_id')->nullable()->after('id')->constrained('ledger_vouchers')->restrictOnDelete();
            $table->foreignId('party_bank_account_id')->nullable()->after('person_bank_account_id')->constrained('person_bank_accounts')->restrictOnDelete();
            $table->foreignId('bank_statement_line_id')->nullable()->after('party_bank_account_id')->constrained('bank_statement_lines')->nullOnDelete();
            $table->foreignId('party_statement_line_id')->nullable()->after('bank_statement_line_id')->constrained('bank_statement_lines')->nullOnDelete();
            $table->string('bank_comment', 1000)->nullable()->after('amount');
            $table->foreignId('sender_person_id')->nullable()->change();
            $table->foreignId('receiver_person_id')->nullable()->change();
            $table->index(['person_bank_account_id', 'entry_date']);
            $table->index(['party_bank_account_id', 'entry_date']);
        });

        Schema::table('bank_statements', function (Blueprint $table) {
            $table->unsignedInteger('duplicate_count')->default(0)->after('line_count');
        });

        DB::statement('UPDATE ledger_entries SET party_bank_account_id = person_bank_account_id, person_bank_account_id = NULL WHERE ledger_voucher_id IS NULL');
        DB::statement("INSERT INTO ledger_vouchers (id, entry_date, direction, created_by, status, version, created_at, updated_at, deleted_at)
            SELECT id, entry_date, CASE WHEN entry_type = 'debit' THEN 'received' ELSE 'paid' END, created_by, status, 1, created_at, updated_at, deleted_at
            FROM ledger_entries WHERE ledger_voucher_id IS NULL");
        DB::statement('UPDATE ledger_entries SET ledger_voucher_id = id WHERE ledger_voucher_id IS NULL');
    }

    public function down(): void
    {
        DB::statement('UPDATE ledger_entries SET person_bank_account_id = party_bank_account_id');
        Schema::table('bank_statements', function (Blueprint $table) {
            $table->dropColumn('duplicate_count');
        });
        Schema::table('ledger_entries', function (Blueprint $table) {
            $table->dropIndex(['person_bank_account_id', 'entry_date']);
            $table->dropIndex(['party_bank_account_id', 'entry_date']);
            $table->dropConstrainedForeignId('ledger_voucher_id');
            $table->dropConstrainedForeignId('party_bank_account_id');
            $table->dropConstrainedForeignId('bank_statement_line_id');
            $table->dropConstrainedForeignId('party_statement_line_id');
            $table->dropColumn('bank_comment');
        });
        Schema::dropIfExists('ledger_vouchers');
    }
};
