<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('local_audit_logs', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('actor_name')->nullable();
            $table->string('action');
            $table->json('details_json')->nullable();
            $table->timestamp('synced_to_cloud_at')->nullable();
            $table->timestamps();

            $table->index(['action']);
            $table->index(['synced_to_cloud_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('local_audit_logs');
    }
};
