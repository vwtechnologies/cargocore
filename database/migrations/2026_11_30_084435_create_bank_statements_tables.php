<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Imported bank statements: the original CSV / PDF file, the period and account categories it covers,
 * and one row per transaction. Super Admin and Admin can view, import and delete statements.
 */
return new class extends Migration
{
    /** @var list<string> */
    private const PERMISSIONS = ['bank-statements.view', 'bank-statements.create', 'bank-statements.delete'];

    public function up(): void
    {
        Schema::create('bank_statements', function (Blueprint $table) {
            $table->id();
            $table->foreignId('person_bank_account_id')->constrained('person_bank_accounts')->restrictOnDelete();
            $table->date('period_from');
            $table->date('period_to');
            $table->json('categories');
            $table->string('original_name');
            $table->string('path');
            $table->string('mime_type', 100);
            $table->unsignedBigInteger('size');
            $table->string('sha256', 64);
            $table->unsignedInteger('line_count')->default(0);
            $table->decimal('total_debit', 19, 2)->default(0);
            $table->decimal('total_credit', 19, 2)->default(0);
            $table->decimal('opening_balance', 19, 2)->nullable();
            $table->decimal('closing_balance', 19, 2)->nullable();
            $table->json('column_mapping')->nullable();
            $table->string('notes', 1000)->nullable();
            $table->foreignId('imported_by')->nullable()->constrained('users')->nullOnDelete();
            $table->boolean('status')->default(true)->index();
            $table->unsignedInteger('version')->default(1);
            $table->timestamps();
            $table->softDeletes();
            $table->index(['person_bank_account_id', 'period_from']);
            $table->index(['person_bank_account_id', 'sha256']);
        });
        Schema::create('bank_statement_lines', function (Blueprint $table) {
            $table->id();
            $table->foreignId('bank_statement_id')->constrained()->cascadeOnDelete();
            $table->unsignedInteger('line_number');
            $table->date('transaction_date');
            $table->date('value_date')->nullable();
            $table->string('description', 1000);
            $table->string('reference', 100)->nullable();
            $table->decimal('debit', 19, 2)->nullable();
            $table->decimal('credit', 19, 2)->nullable();
            $table->decimal('balance', 19, 2)->nullable();
            $table->index(['bank_statement_id', 'line_number']);
            $table->index('transaction_date');
        });
        DB::table('permissions')->insertOrIgnore(array_map(fn (string $name): array => ['name' => $name], self::PERMISSIONS));
        $admin = DB::table('roles')->where('name', 'Admin')->value('id');
        if ($admin) {
            DB::table('permission_role')->insertOrIgnore(DB::table('permissions')->whereIn('name', self::PERMISSIONS)->pluck('id')
                ->map(fn (int $permission): array => ['permission_id' => $permission, 'role_id' => $admin])->all());
        }
    }

    public function down(): void
    {
        $permissions = DB::table('permissions')->whereIn('name', self::PERMISSIONS)->pluck('id');
        DB::table('permission_role')->whereIn('permission_id', $permissions)->delete();
        DB::table('permissions')->whereIn('id', $permissions)->delete();
        Schema::dropIfExists('bank_statement_lines');
        Schema::dropIfExists('bank_statements');
    }
};
