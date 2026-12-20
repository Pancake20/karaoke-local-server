<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('playback_states', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('room_id')->constrained('rooms')->cascadeOnDelete();
            $table->uuid('session_id')->nullable();
            $table->uuid('current_item_id')->nullable();
            $table->string('status', 20)->default('idle');
            $table->unsignedInteger('position_seconds')->default(0);
            $table->unsignedInteger('volume')->default(100);
            $table->timestamps();

            $table->unique(['room_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('playback_states');
    }
};
