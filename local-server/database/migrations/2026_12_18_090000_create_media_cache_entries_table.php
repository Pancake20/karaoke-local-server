<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('media_cache_entries', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('video_id', 11)->unique();
            $table->string('cache_key', 64)->unique();
            $table->string('file_path', 2048);
            $table->unsignedBigInteger('size_bytes');
            $table->unsignedInteger('duration_seconds')->nullable();
            $table->string('codec', 10);
            $table->string('engine', 20);
            $table->timestamps();
            $table->timestamp('last_played_at')->nullable();
            $table->unsignedInteger('play_count')->default(0);

            $table->index(['last_played_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('media_cache_entries');
    }
};
