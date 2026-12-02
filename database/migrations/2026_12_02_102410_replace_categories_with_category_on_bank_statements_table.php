<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Each bank statement now records exactly one account category: the type of money it holds (our account, cheque,
 * company …), so statements, balances and ledgers can be split by it. Statements tagged with several categories
 * keep the first one in the standard order: our account, cheque, beneficiary, employee, company, other.
 */
return new class extends Migration
{
    /** @var list<string> */
    private const ORDER = ['is_our_account', 'is_cheque', 'is_beneficiary', 'is_employee', 'is_company', 'is_other'];

    public function up(): void
    {
        Schema::table('bank_statements', function (Blueprint $table) {
            $table->string('category', 32)->nullable()->after('person_classification_id')->index();
        });
        DB::table('bank_statements')->select(['id', 'categories'])->orderBy('id')->each(function (object $statement): void {
            $chosen = json_decode((string) $statement->categories, true) ?: [];
            $category = collect(self::ORDER)->first(fn (string $key): bool => in_array($key, $chosen, true));
            if ($category !== null) {
                DB::table('bank_statements')->where('id', $statement->id)->update(['category' => $category]);
            }
        });
        Schema::table('bank_statements', function (Blueprint $table) {
            $table->dropColumn('categories');
        });
    }

    public function down(): void
    {
        Schema::table('bank_statements', function (Blueprint $table) {
            $table->json('categories')->nullable()->after('period_to');
        });
        DB::table('bank_statements')->orderBy('id')->select(['id', 'category'])->each(function (object $statement): void {
            DB::table('bank_statements')->where('id', $statement->id)->update(['categories' => json_encode($statement->category ? [$statement->category] : [])]);
        });
        Schema::table('bank_statements', function (Blueprint $table) {
            $table->dropIndex(['category']);
            $table->dropColumn('category');
        });
    }
};
