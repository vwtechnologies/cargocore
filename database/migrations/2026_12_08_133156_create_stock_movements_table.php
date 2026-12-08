<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Stock coming into and going out of godowns, per company (and sub-company) and item (and sub-item). A company's
 * link to a godown follows its stock there: it is added when stock comes in and removed when the stock runs out.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('stock_movements', function (Blueprint $table) {
            $table->id();
            $table->date('movement_date')->index();
            $table->foreignId('godown_id')->constrained('godowns')->restrictOnDelete();
            $table->foreignId('company_id')->constrained('companies')->restrictOnDelete();
            $table->foreignId('sub_company_id')->nullable()->constrained('sub_companies')->restrictOnDelete();
            $table->foreignId('item_id')->constrained('items')->restrictOnDelete();
            $table->foreignId('sub_item_id')->nullable()->constrained('sub_items')->restrictOnDelete();
            $table->string('direction', 3);
            $table->decimal('quantity', 15, 3);
            $table->string('notes', 1000)->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->boolean('status')->default(true)->index();
            $table->unsignedInteger('version')->default(1);
            $table->timestamps();
            $table->softDeletes();
            $table->index(['godown_id', 'company_id', 'item_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('stock_movements');
    }
};
