<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('site_license_cache', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('license_id')->nullable();
            $table->string('site_code')->nullable();
            $table->string('site_name')->nullable();
            $table->json('payload_json')->nullable();
            $table->text('signature')->nullable();
            $table->string('status', 30)->nullable();
            $table->unsignedInteger('max_rooms')->nullable();
            $table->unsignedInteger('offline_grace_days')->default(7);
            $table->unsignedInteger('offline_days_count')->default(0);
            $table->timestamp('issued_at')->nullable();
            $table->timestamp('expires_at')->nullable();
            $table->timestamp('last_verified_online_at')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('site_license_cache');
    }
};
