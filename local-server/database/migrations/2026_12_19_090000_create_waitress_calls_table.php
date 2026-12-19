<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('waitress_calls', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('room_id')->constrained('rooms')->cascadeOnDelete();
            $table->foreignUuid('karaoke_session_id')->constrained('karaoke_sessions')->cascadeOnDelete();
            $table->foreignUuid('device_id')->nullable()->constrained('devices')->nullOnDelete();
            $table->string('status', 20)->default('pending');
            $table->timestamp('requested_at');
            $table->timestamp('resolved_at')->nullable();
            $table->foreignUuid('resolved_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('resolution', 30)->nullable();
            $table->timestamps();

            $table->index(['room_id', 'status']);
            $table->index(['karaoke_session_id', 'status']);
        });

        // One pending waitress call per room; supported by SQLite and PostgreSQL.
        DB::statement("CREATE UNIQUE INDEX waitress_calls_room_id_pending_unique ON waitress_calls (room_id) WHERE status = 'pending'");
    }

    public function down(): void
    {
        DB::statement('DROP INDEX IF EXISTS waitress_calls_room_id_pending_unique');
        Schema::dropIfExists('waitress_calls');
    }
};
