<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Changes waiting for authorization. A user without "Can Input Authorized" on a form doesn't change anything when
 * they save: the save is checked, then held here until an authorizer approves or rejects it. The audit history
 * records who authorized each change.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('pending_changes', function (Blueprint $table) {
            $table->id();
            $table->string('module', 60);
            $table->json('modules');
            $table->string('action', 30);
            $table->string('entity', 60)->nullable();
            $table->unsignedBigInteger('record_id')->nullable();
            $table->string('record_label')->nullable();
            $table->string('method', 10);
            $table->string('path');
            $table->longText('payload');
            $table->json('files')->nullable();
            $table->json('summary');
            $table->foreignId('inputter_id')->constrained('users')->restrictOnDelete();
            $table->string('status', 20)->default('pending');
            $table->foreignId('authorizer_id')->nullable()->constrained('users')->restrictOnDelete();
            $table->text('decision_note')->nullable();
            $table->timestamp('decided_at')->nullable();
            $table->string('ip_address', 45)->nullable();
            $table->timestamps();
            $table->index(['status', 'module']);
            $table->index(['entity', 'record_id']);
            $table->index(['inputter_id', 'status']);
        });

        Schema::table('audit_events', function (Blueprint $table) {
            $table->foreignId('pending_change_id')->nullable()->after('reverted_from_id')->constrained('pending_changes')->nullOnDelete();
            $table->foreignId('authorized_by')->nullable()->after('pending_change_id')->constrained('users')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('audit_events', function (Blueprint $table) {
            $table->dropConstrainedForeignId('authorized_by');
            $table->dropConstrainedForeignId('pending_change_id');
        });
        Schema::dropIfExists('pending_changes');
    }
};
