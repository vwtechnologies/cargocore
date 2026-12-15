<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Default rates for each sub-item, one for the Carry business and one for Mall. They fill in by default when the
 * sub-item is used, and can be changed there. A sub-item without a rate has 0.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('sub_items', function (Blueprint $table) {
            $table->decimal('carry_rate', 19, 2)->default(0)->after('description');
            $table->decimal('mall_rate', 19, 2)->default(0)->after('carry_rate');
        });
    }

    public function down(): void
    {
        Schema::table('sub_items', function (Blueprint $table) {
            $table->dropColumn(['carry_rate', 'mall_rate']);
        });
    }
};
