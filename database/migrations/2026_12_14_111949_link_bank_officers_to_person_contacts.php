<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Keeps each bank officer's numbers and email in the person's Contacts as well.
     *
     * - Person contacts get a third number, so all three officer numbers fit.
     * - Each officer row links to the contact that holds its details, so edits on either side reach the other.
     * - Existing officers with any number or email get a contact named after their bank and branch.
     */
    public function up(): void
    {
        Schema::table('person_contacts', function (Blueprint $table) {
            $table->string('other_number', 50)->nullable()->after('mobile');
            $table->unsignedBigInteger('backfill_officer_id')->nullable();
        });
        Schema::table('bank_officers', function (Blueprint $table) {
            $table->foreignId('person_contact_id')->nullable()->after('person_id')->constrained('person_contacts')->nullOnDelete();
        });
        DB::statement(<<<'SQL'
            INSERT INTO person_contacts (person_id, label, phone, mobile, other_number, email, status, version, created_at, updated_at, backfill_officer_id)
            SELECT o.person_id, LEFT(CONCAT(b.name, ' - ', COALESCE(br.name, 'Bank-wide')), 80), NULLIF(o.contact_number_2, ''), NULLIF(o.contact_number, ''),
                NULLIF(o.contact_number_3, ''), NULLIF(o.email, ''), 1, 1, NOW(), NOW(), o.id
            FROM bank_officers o
            JOIN banks b ON b.id = o.bank_id
            LEFT JOIN bank_branches br ON br.id = o.bank_branch_id
            WHERE o.deleted_at IS NULL AND o.person_contact_id IS NULL
                AND COALESCE(NULLIF(o.contact_number, ''), NULLIF(o.contact_number_2, ''), NULLIF(o.contact_number_3, ''), NULLIF(o.email, '')) IS NOT NULL
            SQL);
        DB::statement('UPDATE bank_officers o JOIN person_contacts c ON c.backfill_officer_id = o.id SET o.person_contact_id = c.id');
        Schema::table('person_contacts', function (Blueprint $table) {
            $table->dropColumn('backfill_officer_id');
        });
    }

    public function down(): void
    {
        Schema::table('bank_officers', function (Blueprint $table) {
            $table->dropConstrainedForeignId('person_contact_id');
        });
        Schema::table('person_contacts', function (Blueprint $table) {
            $table->dropColumn('other_number');
        });
    }
};
