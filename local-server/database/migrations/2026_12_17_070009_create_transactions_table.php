<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('transactions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('session_id')->nullable()->constrained('karaoke_sessions')->nullOnDelete();
            $table->foreignUuid('room_id')->constrained('rooms')->restrictOnDelete();
            $table->foreignUuid('cashier_id')->constrained('users')->restrictOnDelete();
            $table->unsignedInteger('amount');
            $table->string('payment_method', 20);
            $table->string('receipt_number', 30)->unique();
            $table->timestamp('paid_at');
            $table->unsignedInteger('cash_received')->nullable();
            $table->unsignedInteger('change_amount')->default(0);
            $table->text('note')->nullable();
            $table->string('idempotency_key')->nullable();
            $table->timestamp('synced_to_cloud_at')->nullable();
            $table->timestamps();

            $table->index(['paid_at']);
            $table->index(['cashier_id', 'idempotency_key']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('transactions');
    }
};
