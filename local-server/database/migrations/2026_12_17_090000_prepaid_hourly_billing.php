<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('transactions', function (Blueprint $table) {
            $table->string('idempotency_action', 20)->nullable();
            $table->unsignedInteger('billing_minutes')->nullable();
            $table->timestamp('period_start_at')->nullable();
            $table->timestamp('period_end_at')->nullable();
        });

        // Prepaid hourly billing allows one session to have many transactions
        // (one per paid hour block), so the one-transaction-per-session unique
        // index becomes a plain lookup index.
        DB::statement('DROP INDEX IF EXISTS transactions_session_id_unique');
        DB::statement('CREATE INDEX IF NOT EXISTS transactions_session_id_index ON transactions (session_id)');
    }

    public function down(): void
    {
        $multipleTransactions = DB::table('transactions')
            ->select('session_id')
            ->whereNotNull('session_id')
            ->groupBy('session_id')
            ->havingRaw('COUNT(*) > 1')
            ->limit(1)
            ->exists();

        if ($multipleTransactions) {
            throw new RuntimeException(
                'Tidak dapat rollback prepaid_hourly_billing: ada sesi dengan lebih dari satu transaksi. '
                .'Hapus/gabungkan transaksi berlebih terlebih dahulu, lalu jalankan ulang rollback.'
            );
        }

        DB::statement('DROP INDEX IF EXISTS transactions_session_id_index');
        DB::statement('CREATE UNIQUE INDEX IF NOT EXISTS transactions_session_id_unique ON transactions (session_id)');

        Schema::table('transactions', function (Blueprint $table) {
            $table->dropColumn(['idempotency_action', 'billing_minutes', 'period_start_at', 'period_end_at']);
        });
    }
};
