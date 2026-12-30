<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('fnb_categories', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('name', 100);
            $table->string('group_type', 20)->default('drink');
            $table->unsignedInteger('sort_order')->default(0);
            $table->boolean('is_active')->default(true);
            $table->timestamps();

            $table->index(['is_active', 'sort_order']);
        });

        Schema::create('fnb_items', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('category_id')->constrained('fnb_categories')->restrictOnDelete();
            $table->string('name', 120);
            $table->string('description', 500)->nullable();
            $table->unsignedInteger('price');
            $table->string('stock_mode', 20)->default('untracked');
            $table->integer('stock_quantity')->default(0);
            $table->boolean('is_available')->default(true);
            $table->boolean('is_active')->default(true);
            $table->text('image_data')->nullable();
            $table->string('image_mime', 50)->nullable();
            $table->unsignedInteger('sort_order')->default(0);
            $table->timestamps();

            $table->index(['category_id', 'is_active', 'sort_order']);
            $table->index(['is_active', 'is_available']);
        });

        Schema::create('fnb_orders', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('room_id')->constrained('rooms')->restrictOnDelete();
            $table->foreignUuid('karaoke_session_id')->constrained('karaoke_sessions')->restrictOnDelete();
            $table->foreignUuid('device_id')->nullable()->constrained('devices')->nullOnDelete();
            $table->string('status', 20)->default('pending');
            $table->unsignedInteger('subtotal_amount')->default(0);
            $table->boolean('is_settled')->default(false);
            $table->string('note', 500)->nullable();
            $table->string('rejection_reason', 500)->nullable();
            $table->timestamp('ordered_at');
            $table->timestamp('processed_at')->nullable();
            $table->foreignUuid('processed_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('delivered_at')->nullable();
            $table->foreignUuid('delivered_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('rejected_at')->nullable();
            $table->foreignUuid('rejected_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('stock_restored_at')->nullable();
            $table->timestamps();

            $table->index(['karaoke_session_id', 'status']);
            $table->index(['status', 'ordered_at']);
            $table->index(['room_id', 'status']);
        });

        Schema::create('fnb_order_items', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('fnb_order_id')->constrained('fnb_orders')->cascadeOnDelete();
            $table->foreignUuid('fnb_item_id')->constrained('fnb_items')->restrictOnDelete();
            $table->string('item_name', 120);
            $table->unsignedInteger('unit_price');
            $table->unsignedInteger('quantity');
            $table->unsignedInteger('subtotal');
            $table->string('stock_mode', 20)->default('untracked');
            $table->timestamps();

            $table->index(['fnb_order_id']);
            $table->index(['fnb_item_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('fnb_order_items');
        Schema::dropIfExists('fnb_orders');
        Schema::dropIfExists('fnb_items');
        Schema::dropIfExists('fnb_categories');
    }
};
