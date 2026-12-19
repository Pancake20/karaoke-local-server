<?php

namespace Tests\Feature;

use App\Models\Transaction;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schema;
use RuntimeException;
use Tests\TestCase;

class PrepaidMigrationTest extends TestCase
{
    private const PREPAID_MIGRATION = 'database/migrations/2026_12_17_090000_prepaid_hourly_billing.php';

    private const COLUMNS = [
        'idempotency_action',
        'billing_minutes',
        'period_start_at',
        'period_end_at',
    ];

    public function test_prepaid_migration_adds_columns_and_replaces_session_unique_index(): void
    {
        $this->assertTrue(Schema::hasColumns('transactions', self::COLUMNS));

        $indexes = collect(Schema::getIndexes('transactions'))->keyBy('name');

        $this->assertTrue($indexes->has('transactions_session_id_index'));
        $this->assertFalse($indexes->get('transactions_session_id_index')['unique']);
        $this->assertFalse($indexes->has('transactions_session_id_unique'));
        $this->assertTrue($indexes->has('transactions_cashier_idempotency_key_unique'));
        $this->assertTrue($indexes->get('transactions_cashier_idempotency_key_unique')['unique']);
    }

    public function test_prepaid_migration_rolls_back_and_reapplies(): void
    {
        Artisan::call('migrate:rollback', ['--path' => self::PREPAID_MIGRATION]);

        foreach (self::COLUMNS as $column) {
            $this->assertFalse(Schema::hasColumn('transactions', $column), $column.' should be dropped');
        }

        $indexes = collect(Schema::getIndexes('transactions'))->keyBy('name');
        $this->assertTrue($indexes->has('transactions_session_id_unique'));
        $this->assertTrue($indexes->get('transactions_session_id_unique')['unique']);
        $this->assertFalse($indexes->has('transactions_session_id_index'));

        Artisan::call('migrate');

        $this->assertTrue(Schema::hasColumns('transactions', self::COLUMNS));

        $indexes = collect(Schema::getIndexes('transactions'))->keyBy('name');
        $this->assertTrue($indexes->has('transactions_session_id_index'));
        $this->assertFalse($indexes->has('transactions_session_id_unique'));
    }

    public function test_prepaid_migration_rollback_guard_rejects_sessions_with_multiple_transactions(): void
    {
        $cashier = $this->makeCashier();
        $room = $this->makeRoom();
        $session = $this->makeActiveSession($room, $cashier, 60);

        foreach ([1, 2] as $sequence) {
            Transaction::create([
                'session_id' => $session->id,
                'room_id' => $room->id,
                'cashier_id' => $cashier->id,
                'amount' => 75000,
                'payment_method' => Transaction::METHOD_TRANSFER,
                'receipt_number' => 'INV-GUARD-000'.$sequence,
                'paid_at' => now(),
                'billing_minutes' => 60,
            ]);
        }

        $this->expectException(RuntimeException::class);

        Artisan::call('migrate:rollback', ['--path' => self::PREPAID_MIGRATION]);
    }
}
