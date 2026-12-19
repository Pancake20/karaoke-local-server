<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('rooms', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('name');
            $table->foreignUuid('room_type_id')->constrained('room_types')->restrictOnDelete();
            $table->unsignedInteger('hourly_rate');
            $table->string('status', 20)->default('available');
            $table->boolean('is_tablet_locked')->default(false);
            $table->timestamps();

            $table->index(['status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('rooms');
    }
};
