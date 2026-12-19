<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        DB::statement('CREATE UNIQUE INDEX transactions_session_id_unique ON transactions (session_id)');
        DB::statement('CREATE UNIQUE INDEX transactions_cashier_idempotency_key_unique ON transactions (cashier_id, idempotency_key) WHERE idempotency_key IS NOT NULL');
    }

    public function down(): void
    {
        DB::statement('DROP INDEX IF EXISTS transactions_cashier_idempotency_key_unique');
        DB::statement('DROP INDEX IF EXISTS transactions_session_id_unique');
    }
};
