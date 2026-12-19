<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('karaoke_sessions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('room_id')->constrained('rooms')->restrictOnDelete();
            $table->foreignUuid('cashier_id')->constrained('users')->restrictOnDelete();
            $table->string('status', 20)->default('active');
            $table->unsignedInteger('duration_minutes');
            $table->unsignedInteger('rate_per_hour');
            $table->timestamp('started_at');
            $table->timestamp('scheduled_end_at');
            $table->timestamp('actual_end_at')->nullable();
            $table->unsignedInteger('total_amount')->default(0);
            $table->timestamp('warning_sent_at')->nullable();
            $table->timestamps();

            $table->index(['room_id', 'status']);
            $table->index(['status', 'scheduled_end_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('karaoke_sessions');
    }
};
