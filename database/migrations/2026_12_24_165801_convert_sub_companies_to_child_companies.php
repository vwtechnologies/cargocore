<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * There is now one kind of company. Every sub-company becomes a full company whose parent company is the company it
 * belonged to, so it can have its own NTN, STRN, contacts, owners and bank accounts. Its first contact and fax number
 * fill the company's own fields, and every contact and mobile number becomes a company contact (the first one primary).
 * Stock a sub-company held is moved to its new company, and its godown links become company links. The sub-company
 * tables are then dropped.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('sub_companies')) {
            return;
        }

        if (! Schema::hasColumn('companies', 'converted_sub_company_id')) {
            Schema::table('companies', function (Blueprint $table): void {
                $table->unsignedBigInteger('converted_sub_company_id')->nullable()->unique();
            });
        }

        DB::statement(<<<'SQL'
            INSERT INTO `companies` (`status`, `version`, `created_at`, `updated_at`, `deleted_at`, `name`, `address`, `contact_number`, `fax_number`, `website`, `is_default`, `parent_company_id`, `display_sequence`, `converted_sub_company_id`)
            SELECT `s`.`status`, 1, `s`.`created_at`, `s`.`updated_at`, `s`.`deleted_at`, `s`.`name`, `s`.`address`,
                   LEFT(JSON_UNQUOTE(JSON_EXTRACT(`s`.`contact_numbers`, '$[0]')), 50), LEFT(JSON_UNQUOTE(JSON_EXTRACT(`s`.`fax_numbers`, '$[0]')), 50),
                   `s`.`website`, 0, `s`.`company_id`,
                   (SELECT COALESCE(MAX(`display_sequence`), 0) FROM `companies`) + ROW_NUMBER() OVER (ORDER BY `s`.`company_id`, `s`.`display_sequence`, `s`.`id`),
                   `s`.`id`
            FROM `sub_companies` AS `s`
            WHERE NOT EXISTS (SELECT 1 FROM `companies` AS `c` WHERE `c`.`converted_sub_company_id` = `s`.`id`)
            SQL);

        DB::statement("UPDATE `companies` SET `code` = CONCAT('COM-', LPAD(`id`, 6, '0')) WHERE `converted_sub_company_id` IS NOT NULL AND `code` IS NULL");

        DB::statement(<<<'SQL'
            INSERT INTO `company_contacts` (`company_id`, `status`, `version`, `created_at`, `updated_at`, `title`, `is_primary`, `number`, `display_sequence`)
            SELECT `numbers`.`company_id`, 1, 1, NOW(), NOW(), `numbers`.`title`, 0, `numbers`.`number`,
                   ROW_NUMBER() OVER (PARTITION BY `numbers`.`company_id` ORDER BY `numbers`.`kind`, `numbers`.`position`)
            FROM (
                SELECT `c`.`id` AS `company_id`, 1 AS `kind`, `list`.`position`, 'Phone' AS `title`, LEFT(`list`.`number`, 50) AS `number`
                FROM `companies` AS `c`
                JOIN `sub_companies` AS `s` ON `s`.`id` = `c`.`converted_sub_company_id`
                JOIN JSON_TABLE(COALESCE(`s`.`contact_numbers`, '[]'), '$[*]' COLUMNS (`position` FOR ORDINALITY, `number` VARCHAR(255) PATH '$')) AS `list`
                UNION ALL
                SELECT `c`.`id`, 2, `list`.`position`, 'Mobile', LEFT(`list`.`number`, 50)
                FROM `companies` AS `c`
                JOIN `sub_companies` AS `s` ON `s`.`id` = `c`.`converted_sub_company_id`
                JOIN JSON_TABLE(COALESCE(`s`.`mobile_numbers`, '[]'), '$[*]' COLUMNS (`position` FOR ORDINALITY, `number` VARCHAR(255) PATH '$')) AS `list`
            ) AS `numbers`
            WHERE TRIM(`numbers`.`number`) <> ''
              AND NOT EXISTS (SELECT 1 FROM `company_contacts` AS `existing` WHERE `existing`.`company_id` = `numbers`.`company_id`)
            SQL);

        DB::statement(<<<'SQL'
            UPDATE `company_contacts`
            JOIN (
                SELECT MIN(`cc`.`id`) AS `id`
                FROM `company_contacts` AS `cc`
                JOIN `companies` AS `c` ON `c`.`id` = `cc`.`company_id` AND `c`.`converted_sub_company_id` IS NOT NULL
                WHERE `cc`.`deleted_at` IS NULL
                  AND NOT EXISTS (SELECT 1 FROM `company_contacts` AS `p` WHERE `p`.`company_id` = `cc`.`company_id` AND `p`.`is_primary` = 1 AND `p`.`deleted_at` IS NULL)
                GROUP BY `cc`.`company_id`
            ) AS `first` ON `first`.`id` = `company_contacts`.`id`
            SET `company_contacts`.`is_primary` = 1
            SQL);

        if (Schema::hasColumn('stock_movements', 'sub_company_id')) {
            DB::statement('UPDATE `stock_movements` JOIN `companies` ON `companies`.`converted_sub_company_id` = `stock_movements`.`sub_company_id` SET `stock_movements`.`company_id` = `companies`.`id`');
            Schema::table('stock_movements', function (Blueprint $table): void {
                $table->dropForeign(['sub_company_id']);
                $table->dropColumn('sub_company_id');
            });
        }

        if (Schema::hasTable('godown_sub_company')) {
            DB::statement('INSERT IGNORE INTO `company_godown` (`godown_id`, `company_id`, `created_at`, `updated_at`) SELECT `g`.`godown_id`, `c`.`id`, `g`.`created_at`, `g`.`updated_at` FROM `godown_sub_company` AS `g` JOIN `companies` AS `c` ON `c`.`converted_sub_company_id` = `g`.`sub_company_id`');
            Schema::drop('godown_sub_company');
        }

        Schema::drop('sub_companies');

        Schema::table('companies', function (Blueprint $table): void {
            $table->dropUnique(['converted_sub_company_id']);
            $table->dropColumn('converted_sub_company_id');
        });
    }

    /**
     * Brings back the empty sub-company tables and the stock column. The converted companies stay as child companies.
     */
    public function down(): void
    {
        if (Schema::hasTable('sub_companies')) {
            return;
        }

        Schema::create('sub_companies', function (Blueprint $table): void {
            $table->id();
            $table->string('code', 50)->nullable()->unique();
            $table->boolean('status')->default(true)->index();
            $table->unsignedInteger('version')->default(1);
            $table->timestamps();
            $table->softDeletes();
            $table->foreignId('company_id')->constrained('companies');
            $table->string('name');
            $table->boolean('is_default')->default(false);
            $table->text('address')->nullable();
            $table->string('website')->nullable();
            $table->json('contact_numbers')->nullable();
            $table->json('fax_numbers')->nullable();
            $table->json('mobile_numbers')->nullable();
            $table->unsignedBigInteger('default_guard')->nullable()->storedAs('case when is_default = 1 and deleted_at is null then company_id else null end')->unique();
            $table->unsignedInteger('display_sequence')->default(0)->index();
        });

        Schema::create('godown_sub_company', function (Blueprint $table): void {
            $table->foreignId('godown_id')->constrained('godowns')->cascadeOnDelete();
            $table->foreignId('sub_company_id')->constrained('sub_companies');
            $table->timestamps();
            $table->primary(['godown_id', 'sub_company_id']);
        });

        Schema::table('stock_movements', function (Blueprint $table): void {
            $table->foreignId('sub_company_id')->nullable()->after('company_id')->constrained('sub_companies');
        });
    }
};
