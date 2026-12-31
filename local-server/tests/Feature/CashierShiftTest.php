<?php

namespace Tests\Feature;

use App\Models\CashierShift;
use App\Models\LocalAuditLog;
use App\Models\Transaction;
use Illuminate\Database\QueryException;
use Tests\TestCase;

class CashierShiftTest extends TestCase
{
    public function test_owner_can_open_concurrent_shifts_for_different_cashiers_and_audit_logged(): void
    {
        $owner = $this->makeOwner();
        $cashierA = $this->makeCashier(['name' => 'Kasir Pagi', 'email' => 'pagi@example.test']);
        $cashierB = $this->makeCashier(['name' => 'Kasir Malam', 'email' => 'malam@example.test']);
        $headers = $this->apiHeaders($owner);

        $resA = $this->withHeaders($headers)->postJson('/api/local/shifts', [
            'user_id' => $cashierA->id,
            'label' => 'Shift Pagi',
            'opening_cash' => 100000,
            'opening_note' => 'Modal pecahan kecil',
        ])->assertCreated();

        $resA->assertJsonPath('status', CashierShift::STATUS_OPEN);
        $resA->assertJsonPath('label', 'Shift Pagi');
        $resA->assertJsonPath('cashier.id', $cashierA->id);
        $resA->assertJsonPath('opened_by.id', $owner->id);
        $resA->assertJsonPath('cash_drawer.opening_cash', 100000);
        $resA->assertJsonPath('cash_drawer.cash_sales_total', 0);
        $resA->assertJsonPath('cash_drawer.expected_cash', 100000);
        $resA->assertJsonPath('non_cash.total', 0);
        $resA->assertJsonPath('transaction_count', 0);

        $resB = $this->withHeaders($headers)->postJson('/api/local/shifts', [
            'user_id' => $cashierB->id,
            'opening_cash' => 250000,
        ])->assertCreated();

        $resB->assertJsonPath('status', CashierShift::STATUS_OPEN);
        $resB->assertJsonPath('label', 'Kasir Malam');
        $resB->assertJsonPath('cashier.id', $cashierB->id);

        $list = $this->withHeaders($headers)->getJson('/api/local/shifts?status=open')->assertOk();
        $this->assertCount(2, $list->json());

        $audit = LocalAuditLog::query()->where('action', 'shift.opened')->get();
        $this->assertCount(2, $audit);
    }

    public function test_same_cashier_cannot_have_two_open_shifts_and_db_enforces_partial_unique_index(): void
    {
        $owner = $this->makeOwner();
        $cashier = $this->makeCashier();
        $headers = $this->apiHeaders($owner);

        $this->withHeaders($headers)->postJson('/api/local/shifts', [
            'user_id' => $cashier->id,
            'label' => 'Shift 1',
            'opening_cash' => 100000,
        ])->assertCreated();

        $dup = $this->withHeaders($headers)->postJson('/api/local/shifts', [
            'user_id' => $cashier->id,
            'label' => 'Shift 2',
            'opening_cash' => 50000,
        ]);
        $this->assertErrorEnvelope($dup, 409, 'operation_rejected');

        // Direct DB insert must also fail because of the partial unique index.
        $this->expectException(QueryException::class);
        CashierShift::create([
            'user_id' => $cashier->id,
            'label' => 'Direct Duplicate',
            'opening_cash' => 0,
            'status' => CashierShift::STATUS_OPEN,
            'opened_by_user_id' => $owner->id,
            'opened_at' => now(),
        ]);
    }

    public function test_cashier_cannot_manage_shifts_and_cannot_open_for_owner_or_inactive(): void
    {
        $owner = $this->makeOwner();
        $cashier = $this->makeCashier();
        $inactive = $this->makeCashier(['is_active' => false]);

        $cashierHeaders = $this->apiHeaders($cashier);
        $this->assertErrorEnvelope(
            $this->withHeaders($cashierHeaders)->getJson('/api/local/shifts'),
            403,
            'forbidden'
        );
        $this->assertErrorEnvelope(
            $this->withHeaders($cashierHeaders)->postJson('/api/local/shifts', [
                'user_id' => $cashier->id,
                'label' => 'Illegal',
                'opening_cash' => 0,
            ]),
            403,
            'forbidden'
        );

        $ownerHeaders = $this->apiHeaders($owner);
        $this->assertErrorEnvelope(
            $this->withHeaders($ownerHeaders)->postJson('/api/local/shifts', [
                'user_id' => $owner->id,
                'label' => 'Owner Shift',
                'opening_cash' => 100000,
            ]),
            422,
            'validation_error'
        );
        $this->assertErrorEnvelope(
            $this->withHeaders($ownerHeaders)->postJson('/api/local/shifts', [
                'user_id' => $inactive->id,
                'label' => 'Inactive Shift',
                'opening_cash' => 100000,
            ]),
            422,
            'operation_rejected'
        );
    }

    public function test_login_gate_blocks_cashier_without_open_shift_and_allows_owner(): void
    {
        $owner = $this->makeOwner(['email' => 'owner-gate@example.test']);
        $cashier = $this->makeCashier(['email' => 'cashier-gate@example.test']);

        // Owner always logs in without shift.
        $this->postJson('/api/local/login', [
            'email' => $owner->email,
            'password' => 'password',
        ])->assertOk();

        // Cashier without open shift is rejected with 403 shift_not_open.
        $blocked = $this->postJson('/api/local/login', [
            'email' => $cashier->email,
            'password' => 'password',
        ]);
        $this->assertErrorEnvelope($blocked, 403, 'shift_not_open');
        $blocked->assertJsonPath(
            'message',
            'Shift Anda belum dibuka oleh Owner. Hubungi Owner untuk membuka shift.'
        );

        // Once Owner opens a shift, cashier can log in.
        $this->withHeaders($this->apiHeaders($owner))->postJson('/api/local/shifts', [
            'user_id' => $cashier->id,
            'label' => 'Shift Pagi',
            'opening_cash' => 150000,
        ])->assertCreated();

        $this->postJson('/api/local/login', [
            'email' => $cashier->email,
            'password' => 'password',
        ])->assertOk()->assertJsonPath('user.id', $cashier->id);
    }

    public function test_transactions_attributed_to_shift_reconciliation_discrepancy_and_token_revocation(): void
    {
        $this->installLicense();
        $owner = $this->makeOwner();
        $cashier = $this->makeCashier(['email' => 'tx-cashier@example.test']);
        $ownerHeaders = $this->apiHeaders($owner);

        $roomA = $this->makeRoom(['name' => 'Room A', 'hourly_rate' => 100000]);
        $roomB = $this->makeRoom(['name' => 'Room B', 'hourly_rate' => 100000]);
        $roomC = $this->makeRoom(['name' => 'Room C', 'hourly_rate' => 100000]);

        $shiftId = $this->withHeaders($ownerHeaders)->postJson('/api/local/shifts', [
            'user_id' => $cashier->id,
            'label' => 'Shift Sore',
            'opening_cash' => 100000,
        ])->assertCreated()->json('id');

        $loginToken = $this->postJson('/api/local/login', [
            'email' => $cashier->email,
            'password' => 'password',
        ])->assertOk()->json('token');
        $cashierHeaders = [
            'Authorization' => 'Bearer '.$loginToken,
            'Accept' => 'application/json',
        ];

        // Cashier cash transaction: 100,000 (roomA still active during closing!)
        $txCashId = $this->withHeaders($cashierHeaders)->postJson('/api/local/sessions/start', [
            'room_id' => $roomA->id,
            'duration_minutes' => 60,
            'payment_method' => Transaction::METHOD_CASH,
            'cash_received' => 150000,
        ])->assertCreated()->json('transaction.id');

        // Cashier QRIS transaction: 100,000
        $txQrisId = $this->withHeaders($cashierHeaders)->postJson('/api/local/sessions/start', [
            'room_id' => $roomB->id,
            'duration_minutes' => 60,
            'payment_method' => Transaction::METHOD_QRIS_STATIC,
        ])->assertCreated()->json('transaction.id');

        // Owner transaction must NOT be attributed to the cashier shift.
        $txOwnerId = $this->withHeaders($ownerHeaders)->postJson('/api/local/sessions/start', [
            'room_id' => $roomC->id,
            'duration_minutes' => 60,
            'payment_method' => Transaction::METHOD_CASH,
            'cash_received' => 100000,
        ])->assertCreated()->json('transaction.id');

        $this->assertSame($shiftId, Transaction::query()->find($txCashId)?->cashier_shift_id);
        $this->assertSame($shiftId, Transaction::query()->find($txQrisId)?->cashier_shift_id);
        $this->assertNull(Transaction::query()->find($txOwnerId)?->cashier_shift_id);

        // Preview before closing
        $preview = $this->withHeaders($ownerHeaders)->getJson("/api/local/shifts/{$shiftId}")->assertOk();
        $preview->assertJsonPath('cash_drawer.opening_cash', 100000);
        $preview->assertJsonPath('cash_drawer.cash_sales_total', 100000);
        $preview->assertJsonPath('cash_drawer.expected_cash', 200000);
        $preview->assertJsonPath('non_cash.qris_static', 100000);
        $preview->assertJsonPath('non_cash.transfer', 0);
        $preview->assertJsonPath('non_cash.edc', 0);
        $preview->assertJsonPath('non_cash.total', 100000);
        $preview->assertJsonPath('transaction_count', 2);

        // Discrepancy without note must fail 422.
        $missingNote = $this->withHeaders($ownerHeaders)->postJson("/api/local/shifts/{$shiftId}/close", [
            'actual_cash' => 195000,
            'closing_note' => '   ',
        ]);
        $this->assertErrorEnvelope($missingNote, 422, 'validation_error');
        $missingNote->assertJsonStructure(['errors' => ['closing_note']]);

        // Closing with discrepancy + note succeeds even though sessions are active.
        $closed = $this->withHeaders($ownerHeaders)->postJson("/api/local/shifts/{$shiftId}/close", [
            'actual_cash' => 195000,
            'closing_note' => 'Kurang 5rb untuk kembalian',
        ])->assertOk();

        $closed->assertJsonPath('status', CashierShift::STATUS_CLOSED);
        $closed->assertJsonPath('cash_drawer.expected_cash', 200000);
        $closed->assertJsonPath('cash_drawer.actual_cash', 195000);
        $closed->assertJsonPath('cash_drawer.cash_difference', -5000);
        $closed->assertJsonPath('cash_drawer.has_discrepancy', true);
        $closed->assertJsonPath('closing_note', 'Kurang 5rb untuk kembalian');
        $closed->assertJsonPath('closed_by.id', $owner->id);

        // Audit log written
        $audit = LocalAuditLog::query()->where('action', 'shift.closed')->first();
        $this->assertNotNull($audit);
        $this->assertSame(-5000, $audit->details_json['cash_difference']);

        // Cashier Sanctum token MUST be revoked immediately.
        $this->app['auth']->forgetGuards();
        $afterClose = $this->withHeaders($cashierHeaders)->getJson('/api/local/me');
        $this->assertErrorEnvelope($afterClose, 401, 'unauthenticated');

        // Closing again returns 409 conflict.
        $reclose = $this->withHeaders($ownerHeaders)->postJson("/api/local/shifts/{$shiftId}/close", [
            'actual_cash' => 200000,
        ]);
        $this->assertErrorEnvelope($reclose, 409, 'operation_rejected');
    }

    public function test_exact_cash_closing_allows_empty_note(): void
    {
        $owner = $this->makeOwner();
        $cashier = $this->makeCashier();
        $headers = $this->apiHeaders($owner);

        $shiftId = $this->withHeaders($headers)->postJson('/api/local/shifts', [
            'user_id' => $cashier->id,
            'label' => 'Shift Pas',
            'opening_cash' => 50000,
        ])->assertCreated()->json('id');

        $closed = $this->withHeaders($headers)->postJson("/api/local/shifts/{$shiftId}/close", [
            'actual_cash' => 50000,
        ])->assertOk();

        $closed->assertJsonPath('status', CashierShift::STATUS_CLOSED);
        $closed->assertJsonPath('cash_drawer.cash_difference', 0);
        $closed->assertJsonPath('cash_drawer.has_discrepancy', false);
        $closed->assertJsonPath('closing_note', null);
    }
}
