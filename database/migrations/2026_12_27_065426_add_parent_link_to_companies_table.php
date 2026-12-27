<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * How a company with a parent relates to it: a group company's ledger rolls up into its parent, while a linked
 * company keeps separate books and counts for the parent only when money is transferred to it. Existing
 * sub-companies start as group companies.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('companies', function (Blueprint $table): void {
            $table->string('parent_link', 10)->nullable()->after('parent_company_id');
        });
        DB::table('companies')->whereNotNull('parent_company_id')->update(['parent_link' => 'group']);
    }

    public function down(): void
    {
        Schema::table('companies', function (Blueprint $table): void {
            $table->dropColumn('parent_link');
        });
    }
};
