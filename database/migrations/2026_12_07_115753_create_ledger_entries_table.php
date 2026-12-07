<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Ledger entries filled in by hand: money a sender sent to a receiver, posted as a credit to the receiver's
 * business role in one company. Super Admin and Admin can add entries.
 */
return new class extends Migration
{
    /** @var list<string> */
    private const PERMISSIONS = ['ledgers.create'];

    public function up(): void
    {
        Schema::create('ledger_entries', function (Blueprint $table) {
            $table->id();
            $table->date('entry_date');
            $table->foreignId('sender_person_id')->constrained('people')->restrictOnDelete();
            $table->foreignId('receiver_person_id')->constrained('people')->restrictOnDelete();
            $table->foreignId('company_id')->constrained('companies')->restrictOnDelete();
            $table->foreignId('person_classification_id')->constrained('person_classifications')->restrictOnDelete();
            $table->foreignId('person_bank_account_id')->nullable()->constrained('person_bank_accounts')->restrictOnDelete();
            $table->string('payment_mode', 20);
            $table->decimal('amount', 19, 2);
            $table->string('notes', 1000)->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->boolean('status')->default(true)->index();
            $table->unsignedInteger('version')->default(1);
            $table->timestamps();
            $table->softDeletes();
            $table->index(['receiver_person_id', 'company_id', 'entry_date']);
            $table->index(['person_classification_id', 'entry_date']);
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
        Schema::dropIfExists('ledger_entries');
    }
};
