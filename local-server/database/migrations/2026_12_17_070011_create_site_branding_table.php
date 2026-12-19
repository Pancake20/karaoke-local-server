<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('site_branding', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('site_name')->default('Karaoke');
            $table->string('logo_url', 2048)->nullable();
            $table->string('logo_type', 10)->default('image');
            $table->string('primary_color', 20)->nullable();
            $table->json('theme')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('site_branding');
    }
};
