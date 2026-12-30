<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('karaoke_sessions', function (Blueprint $table) {
            $table->unsignedInteger('initial_duration_minutes')->nullable();
            $table->unsignedInteger('paid_duration_minutes')->default(0);
            $table->unsignedInteger('free_duration_minutes')->default(0);

            $table->index(['started_at', 'paid_duration_minutes'], 'karaoke_sessions_started_at_paid_idx');
        });

        DB::statement('UPDATE karaoke_sessions SET initial_duration_minutes = duration_minutes, paid_duration_minutes = duration_minutes WHERE initial_duration_minutes IS NULL');

        Schema::create('session_extensions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('karaoke_session_id')->constrained('karaoke_sessions')->cascadeOnDelete();
            $table->foreignUuid('room_id')->constrained('rooms')->restrictOnDelete();
            $table->uuid('extension_request_id')->nullable();
            $table->foreignUuid('transaction_id')->nullable()->constrained('transactions')->nullOnDelete();
            $table->foreignUuid('approved_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->unsignedInteger('duration_minutes');
            $table->unsignedInteger('amount');
            $table->boolean('is_paid')->default(true);
            $table->timestamp('period_start_at')->nullable();
            $table->timestamp('period_end_at')->nullable();
            $table->timestamps();

            $table->index(['karaoke_session_id', 'is_paid']);
        });

        Schema::create('session_extension_requests', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('room_id')->constrained('rooms')->cascadeOnDelete();
            $table->foreignUuid('karaoke_session_id')->constrained('karaoke_sessions')->cascadeOnDelete();
            $table->foreignUuid('device_id')->nullable()->constrained('devices')->nullOnDelete();
            $table->unsignedInteger('duration_minutes');
            $table->unsignedInteger('estimated_amount');
            $table->string('status', 20)->default('pending');
            $table->string('note', 500)->nullable();
            $table->string('rejection_reason', 500)->nullable();
            $table->timestamp('requested_at');
            $table->timestamp('resolved_at')->nullable();
            $table->foreignUuid('resolved_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['karaoke_session_id', 'status']);
            $table->index(['status', 'requested_at']);
        });

        // Max 1 pending extension request per room at a time (SQLite & PostgreSQL).
        DB::statement("CREATE UNIQUE INDEX session_extension_requests_room_pending_unique ON session_extension_requests (room_id) WHERE status = 'pending'");
    }

    public function down(): void
    {
        DB::statement('DROP INDEX IF EXISTS session_extension_requests_room_pending_unique');
        Schema::dropIfExists('session_extension_requests');
        Schema::dropIfExists('session_extensions');

        Schema::table('karaoke_sessions', function (Blueprint $table) {
            $table->dropIndex('karaoke_sessions_started_at_paid_idx');
            $table->dropColumn(['initial_duration_minutes', 'paid_duration_minutes', 'free_duration_minutes']);
        });
    }
};
