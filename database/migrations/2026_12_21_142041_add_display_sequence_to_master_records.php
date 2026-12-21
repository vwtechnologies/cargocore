<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Each table that gets a display sequence, with the column its sequence runs within (null: one sequence for the whole table).
     *
     * @var array<string, string|null>
     */
    private const TABLES = [
        'companies' => null, 'company_contacts' => 'company_id', 'company_emails' => 'company_id', 'company_addresses' => 'company_id',
        'company_owners' => 'company_id', 'sub_companies' => 'company_id', 'cities' => 'country_id', 'banks' => null,
        'bank_branches' => 'bank_id', 'bank_branch_contacts' => 'bank_branch_id', 'bank_officers' => 'bank_id', 'employee_types' => null,
        'business_types' => null, 'markas' => null, 'items' => null, 'sub_items' => 'item_id', 'godowns' => null, 'ports' => null,
        'people' => null, 'person_contacts' => 'person_id', 'person_markas' => 'person_id', 'person_bank_accounts' => null,
        'person_companies' => 'person_id', 'person_classifications' => 'person_company_id', 'cheques' => null,
    ];

    /** Adds the display sequence and numbers existing rows in their current (id) order, so nothing moves until a user changes it. */
    public function up(): void
    {
        foreach (self::TABLES as $table => $scope) {
            Schema::table($table, function (Blueprint $blueprint) use ($table) {
                $blueprint->unsignedInteger('display_sequence')->default(0);
                $blueprint->index('display_sequence', $table.'_display_sequence_index');
            });
            $partition = $scope ? 'PARTITION BY `'.$scope.'` ' : '';
            DB::statement('UPDATE `'.$table.'` AS `target` JOIN (SELECT `id`, ROW_NUMBER() OVER ('.$partition.'ORDER BY `deleted_at` IS NOT NULL, `id`) AS `position` FROM `'.$table.'`) AS `numbered` ON `numbered`.`id` = `target`.`id` SET `target`.`display_sequence` = `numbered`.`position` WHERE `target`.`display_sequence` = 0');
        }
        DB::table('record_locks')->insertOrIgnore(['name' => 'display_order']);
    }

    public function down(): void
    {
        foreach (self::TABLES as $table => $scope) {
            Schema::table($table, function (Blueprint $blueprint) use ($table) {
                $blueprint->dropIndex($table.'_display_sequence_index');
                $blueprint->dropColumn('display_sequence');
            });
        }
        DB::table('record_locks')->where('name', 'display_order')->delete();
    }
};
