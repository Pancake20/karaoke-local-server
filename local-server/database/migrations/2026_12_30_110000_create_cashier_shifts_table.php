<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('cashier_shifts', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('user_id')->constrained('users')->restrictOnDelete();
            $table->string('label', 100);
            $table->unsignedBigInteger('opening_cash')->default(0);
            $table->string('opening_note', 500)->nullable();
            $table->string('status', 20)->default('open');
            $table->foreignUuid('opened_by_user_id')->constrained('users')->restrictOnDelete();
            $table->timestamp('opened_at');
            $table->foreignUuid('closed_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('closed_at')->nullable();
            $table->unsignedBigInteger('expected_cash')->nullable();
            $table->unsignedBigInteger('actual_cash')->nullable();
            $table->bigInteger('cash_difference')->nullable();
            $table->string('closing_note', 500)->nullable();
            $table->timestamps();

            $table->index(['status', 'opened_at'], 'cashier_shifts_status_opened_idx');
            $table->index(['user_id', 'status'], 'cashier_shifts_user_status_idx');
        });

        // One active open shift per cashier at a time (SQLite & PostgreSQL).
        // Multiple different cashiers may hold concurrent open shifts.
        DB::statement("CREATE UNIQUE INDEX cashier_shifts_user_open_unique ON cashier_shifts (user_id) WHERE status = 'open'");

        Schema::table('transactions', function (Blueprint $table) {
            $table->foreignUuid('cashier_shift_id')
                ->nullable()
                ->after('cashier_id')
                ->constrained('cashier_shifts')
                ->nullOnDelete();

            $table->index('cashier_shift_id', 'transactions_cashier_shift_id_idx');
        });
    }

    public function down(): void
    {
        Schema::table('transactions', function (Blueprint $table) {
            $table->dropIndex('transactions_cashier_shift_id_idx');
            $table->dropConstrainedForeignId('cashier_shift_id');
        });

        DB::statement('DROP INDEX IF EXISTS cashier_shifts_user_open_unique');
        Schema::dropIfExists('cashier_shifts');
    }
};
