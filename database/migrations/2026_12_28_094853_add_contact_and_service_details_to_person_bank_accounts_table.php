<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Adds an account's opening date, extra mobile and contact numbers, its email, SMS numbers
 * (each with or without balance), internet banking links and login, and its activated services.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('person_bank_accounts', function (Blueprint $table) {
            $table->date('account_opening_date')->nullable()->after('opening_balance_date');
            $table->string('mobile_number_2', 50)->nullable()->after('mobile_number');
            $table->string('contact_number_1', 50)->nullable()->after('mobile_number_2');
            $table->string('contact_number_2', 50)->nullable()->after('contact_number_1');
            $table->string('contact_number_3', 50)->nullable()->after('contact_number_2');
            $table->string('account_email', 255)->nullable()->after('contact_number_3');
            $table->string('sms_number_1', 50)->nullable()->after('account_email');
            $table->boolean('sms_number_1_with_balance')->default(false)->after('sms_number_1');
            $table->string('sms_number_2', 50)->nullable()->after('sms_number_1_with_balance');
            $table->boolean('sms_number_2_with_balance')->default(false)->after('sms_number_2');
            $table->string('internet_banking_link_1', 255)->nullable()->after('sms_number_2_with_balance');
            $table->string('internet_banking_link_2', 255)->nullable()->after('internet_banking_link_1');
            $table->string('internet_banking_link_3', 255)->nullable()->after('internet_banking_link_2');
            $table->string('internet_banking_username', 100)->nullable()->after('internet_banking_link_3');
            $table->string('internet_banking_status', 30)->nullable()->after('internet_banking_username');
            $table->json('internet_banking_types')->nullable()->after('internet_banking_status');
            $table->json('email_statement_periods')->nullable()->after('internet_banking_types');
            $table->string('sms_alert', 20)->nullable()->after('email_statement_periods');
        });
    }

    public function down(): void
    {
        Schema::table('person_bank_accounts', function (Blueprint $table) {
            $table->dropColumn([
                'account_opening_date',
                'mobile_number_2',
                'contact_number_1',
                'contact_number_2',
                'contact_number_3',
                'account_email',
                'sms_number_1',
                'sms_number_1_with_balance',
                'sms_number_2',
                'sms_number_2_with_balance',
                'internet_banking_link_1',
                'internet_banking_link_2',
                'internet_banking_link_3',
                'internet_banking_username',
                'internet_banking_status',
                'internet_banking_types',
                'email_statement_periods',
                'sms_alert',
            ]);
        });
    }
};
