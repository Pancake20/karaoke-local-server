<?php

namespace Tests\Feature;

use App\Events\SessionWarning;
use App\Models\KaraokeSession;
use App\Models\Transaction;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Str;
use Tests\TestCase;

class SessionsTest extends TestCase
{
    public function test_start_session_returns_session_room_transaction_receipt_and_is_listed(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();

        $cashier = $this->makeCashier(['name' => 'Kasir Utama']);
        $headers = $this->apiHeaders($cashier);
        $room = $this->makeRoom(['name' => 'Ruang Utama', 'hourly_rate' => 80000]);

        $start = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $start->assertCreated();
        $start->assertJsonMissingPath('data');
        $start->assertJsonStructure([
            'session' => [
                'id', 'room_id', 'room_name', 'cashier_id', 'cashier_name', 'started_at',
                'scheduled_end_at', 'actual_end_at', 'status', 'duration_minutes',
                'rate_per_hour', 'total_amount', 'is_prepaid',
            ],
            'transaction' => [
                'id', 'session_id', 'room_id', 'room_name', 'amount', 'payment_method',
                'receipt_number', 'paid_at', 'cashier_id', 'cashier_name', 'cash_received',
                'change', 'note', 'is_prepaid', 'billing_minutes', 'period_start_at', 'period_end_at',
            ],
            'receipt' => [
                'site_name', 'receipt_number', 'room_name', 'cashier_name', 'started_at_label',
                'ended_at_label', 'duration_label', 'rate_label', 'amount', 'amount_label',
                'payment_method', 'payment_method_label', 'cash_received_label', 'change_label',
                'note', 'printed_at_label', 'is_prepaid', 'billing_minutes', 'billing_label',
            ],
            'room' => [
                'id', 'name', 'room_type_id', 'room_type_name', 'hourly_rate', 'status',
                'is_tablet_locked', 'device_online', 'tablet_online', 'current_session_id',
            ],
        ]);
        $start->assertJsonPath('session.room_id', $room->id);
        $start->assertJsonPath('session.room_name', 'Ruang Utama');
        $start->assertJsonPath('session.cashier_id', $cashier->id);
        $start->assertJsonPath('session.cashier_name', 'Kasir Utama');
        $start->assertJsonPath('session.status', 'active');
        $start->assertJsonPath('session.duration_minutes', 60);
        $start->assertJsonPath('session.rate_per_hour', 80000);
        $start->assertJsonPath('session.total_amount', 80000);
        $start->assertJsonPath('session.is_prepaid', true);
        $start->assertJsonPath('session.started_at', $base->toIso8601String());
        $start->assertJsonPath('session.scheduled_end_at', $base->copy()->addMinutes(60)->toIso8601String());
        $start->assertJsonPath('session.actual_end_at', null);
        $start->assertJsonPath('transaction.amount', 80000);
        $start->assertJsonPath('transaction.payment_method', 'transfer');
        $start->assertJsonPath('transaction.billing_minutes', 60);
        $start->assertJsonPath('receipt.duration_label', '1 jam');
        $start->assertJsonPath('receipt.amount_label', 'Rp 80.000');
        $start->assertJsonPath('room.status', 'occupied');
        $sessionId = $start->json('session.id');
        $start->assertJsonPath('room.current_session_id', $sessionId);

        $show = $this->withHeaders($headers)->getJson("/api/local/sessions/{$sessionId}");
        $show->assertOk();
        $show->assertJsonPath('id', $sessionId);
        $show->assertJsonPath('is_prepaid', true);

        $list = $this->withHeaders($headers)->getJson('/api/local/sessions');
        $list->assertOk();
        $list->assertJsonMissingPath('data');
        $this->assertContains($sessionId, array_column($list->json(), 'id'));

        $filtered = $this->withHeaders($headers)->getJson('/api/local/sessions?status=active&room_id='.$room->id);
        $filtered->assertOk();
        $this->assertCount(1, $filtered->json());

        $endedFilter = $this->withHeaders($headers)->getJson('/api/local/sessions?status=ended');
        $endedFilter->assertOk();
        $this->assertCount(0, $endedFilter->json());

        $invalidFilter = $this->withHeaders($headers)->getJson('/api/local/sessions?status=unknown');
        $this->assertErrorEnvelope($invalidFilter, 422, 'validation_error');

        $room2 = $this->makeRoom();
        $alias = $this->withHeaders($headers)->postJson('/api/local/sessions', [
            'room_id' => $room2->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $alias->assertCreated();
        $alias->assertJsonPath('session.room_id', $room2->id);
    }

    public function test_start_session_validation_room_conflicts_and_max_rooms(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense(['max_rooms' => 6]);

        $owner = $this->makeOwner();
        $headers = $this->apiHeaders($owner);
        $room = $this->makeRoom();

        $tooShort = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 30,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($tooShort, 422, 'validation_error');
        $tooShort->assertJsonStructure(['errors' => ['duration_minutes']]);

        $tooLong = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 730,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($tooLong, 422, 'validation_error');

        $notMultiple = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 90,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($notMultiple, 422, 'validation_error');
        $notMultiple->assertJsonStructure(['errors' => ['duration_minutes']]);

        $missingRoom = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => (string) Str::uuid(),
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($missingRoom, 422, 'validation_error');
        $missingRoom->assertJsonStructure(['errors' => ['room_id']]);

        $maintenance = $this->makeRoom(['status' => 'maintenance']);
        $maintResponse = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $maintenance->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($maintResponse, 422, 'operation_rejected');
        $maintResponse->assertJsonStructure(['errors' => ['room_id']]);

        $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ])->assertCreated();

        $occupied = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($occupied, 422, 'operation_rejected');

        $this->installLicense(['max_rooms' => 1]);
        $room2 = $this->makeRoom();
        $limitResponse = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room2->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($limitResponse, 422, 'room_limit_reached');
    }

    public function test_start_session_allowed_in_grace_period_and_blocked_when_suspended(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $owner = $this->makeOwner();
        $headers = $this->apiHeaders($owner);

        $room = $this->makeRoom();
        $this->installLicense([], 5);
        $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ])->assertCreated();

        $room2 = $this->makeRoom();
        $this->installLicense(['status' => 'suspended']);
        $blocked = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room2->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($blocked, 403, 'license_suspended');
    }

    public function test_extend_session_updates_duration_cumulative_cap_and_license(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();
        $owner = $this->makeOwner();
        $headers = $this->apiHeaders($owner);

        $room1 = $this->makeRoom();
        $session1 = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room1->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ])->assertCreated()->json('session.id');

        $extend = $this->withHeaders($headers)->postJson("/api/local/sessions/{$session1}/extend", [
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $extend->assertOk();
        $extend->assertJsonPath('session.id', $session1);
        $extend->assertJsonPath('session.duration_minutes', 120);
        $extend->assertJsonPath('session.total_amount', 150000);
        $extend->assertJsonPath('session.scheduled_end_at', $base->copy()->addMinutes(120)->toIso8601String());
        $extend->assertJsonPath('transaction.billing_minutes', 60);
        $extend->assertJsonPath('transaction.amount', 75000);
        $extend->assertJsonPath('receipt.duration_label', '1 jam');
        $extend->assertJsonMissingPath('data');

        $cashier = $this->makeCashier();
        $cashierHeaders = $this->apiHeaders($cashier);

        $cashierInvalidStep = $this->withHeaders($cashierHeaders)->postJson("/api/local/sessions/{$session1}/extend", [
            'duration_minutes' => 15,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($cashierInvalidStep, 422, 'validation_error');
        $cashierInvalidStep->assertJsonStructure(['errors' => ['duration_minutes']]);

        $cashierNotMultiple30 = $this->withHeaders($cashierHeaders)->postJson("/api/local/sessions/{$session1}/extend", [
            'duration_minutes' => 45,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($cashierNotMultiple30, 422, 'validation_error');

        $maxExtend = $this->withHeaders($headers)->postJson("/api/local/sessions/{$session1}/extend", [
            'duration_minutes' => 400,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($maxExtend, 422, 'validation_error');

        $this->withHeaders($headers)->postJson("/api/local/sessions/{$session1}/end", [])->assertOk();

        $endedExtend = $this->withHeaders($headers)->postJson("/api/local/sessions/{$session1}/extend", [
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($endedExtend, 422, 'operation_rejected');

        $room2 = $this->makeRoom();
        $session2 = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room2->id,
            'duration_minutes' => 420,
            'payment_method' => 'transfer',
        ])->assertCreated()->json('session.id');

        $tooLong = $this->withHeaders($headers)->postJson("/api/local/sessions/{$session2}/extend", [
            'duration_minutes' => 360,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($tooLong, 422, 'operation_rejected');
        $tooLong->assertJsonStructure(['errors' => ['duration_minutes']]);

        $maxed = $this->withHeaders($headers)->postJson("/api/local/sessions/{$session2}/extend", [
            'duration_minutes' => 300,
            'payment_method' => 'transfer',
        ]);
        $maxed->assertOk();
        $maxed->assertJsonPath('session.duration_minutes', 720);
        $maxed->assertJsonPath('session.scheduled_end_at', $base->copy()->addMinutes(720)->toIso8601String());

        $this->installLicense(['status' => 'suspended']);
        $blocked = $this->withHeaders($headers)->postJson("/api/local/sessions/{$session2}/extend", [
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($blocked, 403, 'license_suspended');
    }

    public function test_legacy_end_session_pricing_cash_receipt_and_receipt_number_sequence(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();
        $cashier = $this->makeCashier(['name' => 'Kasir Dua']);
        $headers = $this->apiHeaders($cashier);
        $room = $this->makeRoom(['name' => 'Ruang Satu']);

        $session = $this->makeActiveSession($room, $cashier, 60);

        $this->travelTo($base->copy()->addMinutes(90));

        $end = $this->withHeaders($headers)->postJson("/api/local/sessions/{$session->id}/end", [
            'payment_method' => 'cash',
            'cash_received' => 200000,
        ]);
        $end->assertOk();
        $end->assertJsonMissingPath('data');
        $end->assertJsonStructure(['session', 'transaction', 'receipt']);
        $end->assertJsonPath('session.status', 'ended');
        $end->assertJsonPath('session.total_amount', 112500);
        $end->assertJsonPath('session.is_prepaid', false);
        $end->assertJsonPath('transaction.amount', 112500);
        $end->assertJsonPath('transaction.payment_method', 'cash');
        $end->assertJsonPath('transaction.cash_received', 200000);
        $end->assertJsonPath('transaction.change', 87500);
        $end->assertJsonPath('transaction.is_prepaid', false);
        $end->assertJsonPath('transaction.billing_minutes', null);
        $end->assertJsonPath('transaction.receipt_number', 'INV-'.$base->copy()->addMinutes(90)->format('Ymd').'-0001');
        $end->assertJsonPath('receipt.payment_method_label', 'Tunai');
        $end->assertJsonPath('receipt.amount_label', 'Rp 112.500');
        $end->assertJsonPath('receipt.cash_received_label', 'Rp 200.000');
        $end->assertJsonPath('receipt.change_label', 'Rp 87.500');
        $end->assertJsonPath('receipt.duration_label', '1 jam 30 menit');
        $end->assertJsonPath('receipt.room_name', 'Ruang Satu');
        $end->assertJsonPath('receipt.cashier_name', 'Kasir Dua');
        $end->assertJsonPath('receipt.billing_label', null);

        $roomShow = $this->withHeaders($headers)->getJson("/api/local/rooms/{$room->id}");
        $roomShow->assertJsonPath('status', 'available');
        $roomShow->assertJsonPath('current_session_id', null);

        $again = $this->withHeaders($headers)->postJson("/api/local/sessions/{$session->id}/end", [
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($again, 422, 'operation_rejected');

        $room2 = $this->makeRoom();
        $session2 = $this->makeActiveSession($room2, $cashier, 30);
        $end2 = $this->withHeaders($headers)->postJson("/api/local/sessions/{$session2->id}/end", [
            'payment_method' => 'transfer',
            'amount' => 50000,
        ]);
        $end2->assertOk();
        $end2->assertJsonPath('transaction.receipt_number', 'INV-'.$base->copy()->addMinutes(90)->format('Ymd').'-0002');
    }

    public function test_legacy_end_session_payment_methods_cash_validation_and_labels(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();
        $owner = $this->makeOwner();
        $headers = $this->apiHeaders($owner);

        $room1 = $this->makeRoom();
        $session1 = $this->makeActiveSession($room1, $owner, 60);

        $cashMissing = $this->withHeaders($headers)->postJson("/api/local/sessions/{$session1->id}/end", [
            'payment_method' => 'cash',
        ]);
        $this->assertErrorEnvelope($cashMissing, 422, 'validation_error');
        $cashMissing->assertJsonStructure(['errors' => ['cash_received']]);

        $cashLow = $this->withHeaders($headers)->postJson("/api/local/sessions/{$session1->id}/end", [
            'payment_method' => 'cash',
            'amount' => 75000,
            'cash_received' => 10000,
        ]);
        $this->assertErrorEnvelope($cashLow, 422, 'operation_rejected');
        $cashLow->assertJsonStructure(['errors' => ['cash_received']]);

        $cashOk = $this->withHeaders($headers)->postJson("/api/local/sessions/{$session1->id}/end", [
            'payment_method' => 'cash',
            'amount' => 75000,
            'cash_received' => 100000,
        ]);
        $cashOk->assertOk();
        $cashOk->assertJsonPath('transaction.amount', 75000);
        $cashOk->assertJsonPath('transaction.change', 25000);
        $cashOk->assertJsonPath('receipt.payment_method_label', 'Tunai');

        $room2 = $this->makeRoom();
        $session2 = $this->makeActiveSession($room2, $owner, 30);
        $transfer = $this->withHeaders($headers)->postJson("/api/local/sessions/{$session2->id}/end", [
            'payment_method' => 'transfer',
            'amount' => 50000,
        ]);
        $transfer->assertOk();
        $transfer->assertJsonPath('transaction.amount', 50000);
        $transfer->assertJsonPath('transaction.cash_received', null);
        $transfer->assertJsonPath('transaction.change', 0);
        $transfer->assertJsonPath('receipt.payment_method_label', 'Transfer');
        $transfer->assertJsonPath('receipt.cash_received_label', null);
        $transfer->assertJsonPath('receipt.change_label', null);

        $room3 = $this->makeRoom();
        $session3 = $this->makeActiveSession($room3, $owner, 60);
        $qris = $this->withHeaders($headers)->postJson("/api/local/sessions/{$session3->id}/end", [
            'payment_method' => 'qris_static',
            'amount' => 30000,
        ]);
        $qris->assertOk();
        $qris->assertJsonPath('receipt.payment_method_label', 'QRIS');

        $room4 = $this->makeRoom();
        $session4 = $this->makeActiveSession($room4, $owner, 60);
        $edc = $this->withHeaders($headers)->postJson("/api/local/sessions/{$session4->id}/end", [
            'payment_method' => 'edc',
            'amount' => 40000,
        ]);
        $edc->assertOk();
        $edc->assertJsonPath('receipt.payment_method_label', 'EDC');

        $invalidMethod = $this->withHeaders($headers)->postJson("/api/local/sessions/{$session4->id}/end", [
            'payment_method' => 'bitcoin',
        ]);
        $this->assertErrorEnvelope($invalidMethod, 422, 'validation_error');
    }

    public function test_legacy_end_session_idempotency_key_replays_original_response(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();
        $owner = $this->makeOwner();
        $headers = array_merge($this->apiHeaders($owner), ['Idempotency-Key' => 'idem-end-1']);
        $room = $this->makeRoom();
        $session = $this->makeActiveSession($room, $owner, 60);

        $first = $this->withHeaders($headers)->postJson("/api/local/sessions/{$session->id}/end", [
            'payment_method' => 'transfer',
            'amount' => 50000,
        ]);
        $first->assertOk();
        $transactionId = $first->json('transaction.id');
        $receiptNumber = $first->json('transaction.receipt_number');

        $second = $this->withHeaders($headers)->postJson("/api/local/sessions/{$session->id}/end", [
            'payment_method' => 'transfer',
            'amount' => 99999,
        ]);
        $second->assertOk();
        $second->assertJsonPath('transaction.id', $transactionId);
        $second->assertJsonPath('transaction.amount', 50000);
        $second->assertJsonPath('transaction.receipt_number', $receiptNumber);
        $second->assertJsonPath('session.status', 'ended');

        $this->assertSame(1, Transaction::query()->count());
    }

    public function test_legacy_end_session_idempotency_key_rejected_for_another_session(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();
        $owner = $this->makeOwner();
        $headers = $this->apiHeaders($owner);
        $idempotentHeaders = array_merge($headers, ['Idempotency-Key' => 'idem-end-cross']);
        $roomA = $this->makeRoom();
        $roomB = $this->makeRoom();

        $sessionA = $this->makeActiveSession($roomA, $owner, 60);
        $sessionB = $this->makeActiveSession($roomB, $owner, 60);

        $first = $this->withHeaders($idempotentHeaders)->postJson("/api/local/sessions/{$sessionA->id}/end", [
            'payment_method' => 'transfer',
            'amount' => 50000,
        ]);
        $first->assertOk();
        $firstTransactionId = $first->json('transaction.id');

        $rejected = $this->withHeaders($idempotentHeaders)->postJson("/api/local/sessions/{$sessionB->id}/end", [
            'payment_method' => 'transfer',
            'amount' => 40000,
        ]);
        $this->assertErrorEnvelope($rejected, 422, 'operation_rejected');
        $rejected->assertJsonStructure(['errors' => ['idempotency_key']]);

        $this->assertSame(1, Transaction::query()->count());
        $this->assertDatabaseHas('karaoke_sessions', ['id' => $sessionB->id, 'status' => 'active']);
        $this->assertDatabaseMissing('transactions', ['session_id' => $sessionB->id]);
        $this->assertDatabaseHas('transactions', ['id' => $firstTransactionId, 'session_id' => $sessionA->id]);
    }

    public function test_legacy_end_without_idempotency_action_replays_for_end_but_rejects_start(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();
        $owner = $this->makeOwner();
        $headers = array_merge($this->apiHeaders($owner), ['Idempotency-Key' => 'idem-legacy-null-end']);
        $room = $this->makeRoom();
        $roomB = $this->makeRoom();
        $session = $this->makeActiveSession($room, $owner, 60);

        $first = $this->withHeaders($headers)->postJson("/api/local/sessions/{$session->id}/end", [
            'payment_method' => 'transfer',
            'amount' => 50000,
        ]);
        $first->assertOk();
        $transactionId = $first->json('transaction.id');
        $receiptNumber = $first->json('transaction.receipt_number');

        Transaction::query()->whereKey($transactionId)->update(['idempotency_action' => null]);

        $replay = $this->withHeaders($headers)->postJson("/api/local/sessions/{$session->id}/end", [
            'payment_method' => 'transfer',
            'amount' => 99999,
        ]);
        $replay->assertOk();
        $replay->assertJsonPath('transaction.id', $transactionId);
        $replay->assertJsonPath('transaction.amount', 50000);
        $replay->assertJsonPath('transaction.receipt_number', $receiptNumber);

        $wrongStart = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $roomB->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($wrongStart, 422, 'operation_rejected');
        $wrongStart->assertJsonStructure(['errors' => ['idempotency_key']]);

        $this->assertSame(1, Transaction::query()->count());
        $this->assertSame(1, KaraokeSession::query()->count());
    }

    public function test_legacy_payment_without_idempotency_action_replays_with_same_key(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();
        $owner = $this->makeOwner();
        $headers = array_merge($this->apiHeaders($owner), ['Idempotency-Key' => 'idem-legacy-null-payment']);
        $room = $this->makeRoom();
        $session = $this->makeActiveSession($room, $owner, 60);

        $this->travelTo($base->copy()->addMinutes(61));
        $this->artisan('sessions:expire')->assertExitCode(0);

        $first = $this->withHeaders($headers)->postJson('/api/local/transactions', [
            'session_id' => $session->id,
            'payment_method' => 'cash',
            'cash_received' => 100000,
        ]);
        $first->assertCreated();
        $transactionId = $first->json('transaction.id');

        Transaction::query()->whereKey($transactionId)->update(['idempotency_action' => null]);

        $replay = $this->withHeaders($headers)->postJson('/api/local/transactions', [
            'session_id' => $session->id,
            'payment_method' => 'cash',
            'cash_received' => 90000,
        ]);
        $replay->assertCreated();
        $replay->assertJsonPath('transaction.id', $transactionId);
        $replay->assertJsonPath('transaction.amount', 75000);
        $replay->assertJsonPath('transaction.cash_received', 100000);

        $this->assertSame(1, Transaction::query()->count());
    }

    public function test_expire_command_auto_ends_legacy_sessions_and_manual_payment_records_transaction(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();
        $owner = $this->makeOwner();
        $headers = $this->apiHeaders($owner);
        $room = $this->makeRoom();

        $session = $this->makeActiveSession($room, $owner, 60);

        $this->travelTo($base->copy()->addMinutes(61));
        $this->artisan('sessions:expire')->assertExitCode(0);

        $session->refresh();
        $this->assertSame('ended', $session->status);
        $this->assertTrue($session->actual_end_at->equalTo($session->scheduled_end_at));
        $this->assertSame(75000, (int) $session->total_amount);
        $this->assertSame(0, Transaction::query()->count());

        $roomShow = $this->withHeaders($headers)->getJson("/api/local/rooms/{$room->id}");
        $roomShow->assertJsonPath('status', 'available');

        $payment = $this->withHeaders($headers)->postJson('/api/local/transactions', [
            'session_id' => $session->id,
            'payment_method' => 'cash',
            'cash_received' => 100000,
        ]);
        $payment->assertCreated();
        $payment->assertJsonMissingPath('data');
        $payment->assertJsonStructure(['session', 'transaction', 'receipt']);
        $payment->assertJsonPath('transaction.amount', 75000);
        $payment->assertJsonPath('transaction.change', 25000);
        $payment->assertJsonPath('transaction.receipt_number', 'INV-'.$base->format('Ymd').'-0001');

        $duplicate = $this->withHeaders($headers)->postJson('/api/local/transactions', [
            'session_id' => $session->id,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($duplicate, 422, 'operation_rejected');

        $room2 = $this->makeRoom();
        $active = $this->makeActiveSession($room2, $owner, 60);
        $activePayment = $this->withHeaders($headers)->postJson('/api/local/transactions', [
            'session_id' => $active->id,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($activePayment, 422, 'operation_rejected');

        $missing = $this->withHeaders($headers)->postJson('/api/local/transactions', [
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($missing, 422, 'validation_error');
    }

    public function test_prepaid_start_records_cash_transaction_change_and_receipt(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();
        $cashier = $this->makeCashier(['name' => 'Kasir Prepaid']);
        $headers = $this->apiHeaders($cashier);
        $room = $this->makeRoom(['name' => 'Ruang Prepaid', 'hourly_rate' => 150000]);

        $start = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 120,
            'payment_method' => 'cash',
            'cash_received' => 400000,
            'note' => 'Bayar 2 jam di muka',
        ]);

        $start->assertCreated();
        $start->assertJsonPath('session.is_prepaid', true);
        $start->assertJsonPath('session.total_amount', 300000);
        $start->assertJsonPath('session.duration_minutes', 120);
        $start->assertJsonPath('transaction.amount', 300000);
        $start->assertJsonPath('transaction.cash_received', 400000);
        $start->assertJsonPath('transaction.change', 100000);
        $start->assertJsonPath('transaction.billing_minutes', 120);
        $start->assertJsonPath('transaction.period_start_at', $base->toIso8601String());
        $start->assertJsonPath('transaction.period_end_at', $base->copy()->addMinutes(120)->toIso8601String());
        $start->assertJsonPath('receipt.receipt_number', 'INV-'.$base->format('Ymd').'-0001');
        $start->assertJsonPath('receipt.duration_label', '2 jam');
        $start->assertJsonPath('receipt.amount_label', 'Rp 300.000');
        $start->assertJsonPath('receipt.billing_label', 'Pembayaran di Muka');
        $start->assertJsonPath('receipt.is_prepaid', true);
        $start->assertJsonPath('receipt.billing_minutes', 120);

        $this->assertSame(1, Transaction::query()->count());
        $this->assertDatabaseHas('transactions', [
            'session_id' => $start->json('session.id'),
            'amount' => 300000,
            'billing_minutes' => 120,
            'idempotency_action' => 'start',
        ]);
    }

    public function test_prepaid_start_validation_rejects_invalid_durations_payment_and_amount(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();
        $owner = $this->makeOwner();
        $headers = $this->apiHeaders($owner);
        $room = $this->makeRoom(['hourly_rate' => 150000]);

        foreach ([30, 90, 730] as $minutes) {
            $response = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
                'room_id' => $room->id,
                'duration_minutes' => $minutes,
                'payment_method' => 'transfer',
            ]);
            $this->assertErrorEnvelope($response, 422, 'validation_error');
            $response->assertJsonStructure(['errors' => ['duration_minutes']]);
        }

        $missingMethod = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 60,
        ]);
        $this->assertErrorEnvelope($missingMethod, 422, 'validation_error');
        $missingMethod->assertJsonStructure(['errors' => ['payment_method']]);

        $amountInput = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
            'amount' => 1000,
        ]);
        $this->assertErrorEnvelope($amountInput, 422, 'validation_error');
        $amountInput->assertJsonStructure(['errors' => ['amount']]);

        $cashMissing = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 60,
            'payment_method' => 'cash',
        ]);
        $this->assertErrorEnvelope($cashMissing, 422, 'validation_error');
        $cashMissing->assertJsonStructure(['errors' => ['cash_received']]);

        $cashLow = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 60,
            'payment_method' => 'cash',
            'cash_received' => 100000,
        ]);
        $this->assertErrorEnvelope($cashLow, 422, 'operation_rejected');
        $cashLow->assertJsonStructure(['errors' => ['cash_received']]);

        $this->assertSame(0, KaraokeSession::query()->count());
        $this->assertSame(0, Transaction::query()->count());
    }

    public function test_prepaid_end_early_has_no_refund_and_no_new_transaction(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();
        $cashier = $this->makeCashier();
        $headers = $this->apiHeaders($cashier);
        $room = $this->makeRoom(['hourly_rate' => 150000]);

        $sessionId = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 60,
            'payment_method' => 'cash',
            'cash_received' => 150000,
        ])->assertCreated()->json('session.id');

        $this->travelTo($base->copy()->addMinutes(27));

        $end = $this->withHeaders($headers)->postJson("/api/local/sessions/{$sessionId}/end", []);
        $end->assertOk();
        $end->assertJsonMissingPath('transaction');
        $end->assertJsonMissingPath('receipt');
        $end->assertJsonPath('session.status', 'ended');
        $end->assertJsonPath('session.total_amount', 150000);
        $end->assertJsonPath('session.is_prepaid', true);
        $end->assertJsonPath('session.actual_end_at', $base->copy()->addMinutes(27)->toIso8601String());

        $this->assertSame(1, Transaction::query()->count());
        $this->assertSame(150000, (int) KaraokeSession::query()->findOrFail($sessionId)->total_amount);

        $roomShow = $this->withHeaders($headers)->getJson("/api/local/rooms/{$room->id}");
        $roomShow->assertJsonPath('status', 'available');
        $roomShow->assertJsonPath('current_session_id', null);
    }

    public function test_prepaid_end_with_payment_fields_is_rejected_and_keeps_session_active(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();
        $owner = $this->makeOwner();
        $headers = $this->apiHeaders($owner);
        $room = $this->makeRoom(['hourly_rate' => 150000]);

        $sessionId = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ])->assertCreated()->json('session.id');

        $this->travelTo($base->copy()->addMinutes(27));

        foreach ([
            ['payment_method' => 'cash'],
            ['amount' => 150000],
            ['cash_received' => 150000],
        ] as $payload) {
            $rejected = $this->withHeaders($headers)->postJson("/api/local/sessions/{$sessionId}/end", $payload);
            $this->assertErrorEnvelope($rejected, 422, 'operation_rejected');
            $rejected->assertJsonStructure(['errors' => ['payment_method']]);
        }

        $this->assertDatabaseHas('karaoke_sessions', ['id' => $sessionId, 'status' => 'active']);
        $this->assertSame(1, Transaction::query()->where('session_id', $sessionId)->count());

        $end = $this->withHeaders($headers)->postJson("/api/local/sessions/{$sessionId}/end", []);
        $end->assertOk();
        $end->assertJsonPath('session.status', 'ended');
        $end->assertJsonMissingPath('transaction');
        $this->assertSame(1, Transaction::query()->where('session_id', $sessionId)->count());
    }

    public function test_prepaid_extend_records_second_transaction_and_receipt(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();
        $owner = $this->makeOwner();
        $headers = $this->apiHeaders($owner);
        $room = $this->makeRoom(['hourly_rate' => 150000]);

        $sessionId = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 60,
            'payment_method' => 'cash',
            'cash_received' => 150000,
        ])->assertCreated()->json('session.id');

        $this->travelTo($base->copy()->addMinutes(10));

        $extend = $this->withHeaders($headers)->postJson("/api/local/sessions/{$sessionId}/extend", [
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $extend->assertOk();
        $extend->assertJsonPath('session.id', $sessionId);
        $extend->assertJsonPath('session.duration_minutes', 120);
        $extend->assertJsonPath('session.total_amount', 300000);
        $extend->assertJsonPath('session.scheduled_end_at', $base->copy()->addMinutes(120)->toIso8601String());
        $extend->assertJsonPath('session.is_prepaid', true);
        $extend->assertJsonPath('transaction.amount', 150000);
        $extend->assertJsonPath('transaction.billing_minutes', 60);
        $extend->assertJsonPath('transaction.period_start_at', $base->copy()->addMinutes(60)->toIso8601String());
        $extend->assertJsonPath('transaction.period_end_at', $base->copy()->addMinutes(120)->toIso8601String());
        $extend->assertJsonPath('receipt.receipt_number', 'INV-'.$base->format('Ymd').'-0002');
        $extend->assertJsonPath('receipt.duration_label', '1 jam');
        $extend->assertJsonPath('receipt.amount_label', 'Rp 150.000');
        $extend->assertJsonPath('receipt.billing_label', 'Pembayaran di Muka');

        $this->assertSame(2, Transaction::query()->where('session_id', $sessionId)->count());
    }

    public function test_prepaid_auto_end_charges_nothing_extra(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();
        $owner = $this->makeOwner();
        $headers = $this->apiHeaders($owner);
        $room = $this->makeRoom(['hourly_rate' => 150000]);

        $sessionId = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ])->assertCreated()->json('session.id');

        $this->travelTo($base->copy()->addMinutes(61));
        $this->artisan('sessions:expire')->assertExitCode(0);

        $session = KaraokeSession::query()->findOrFail($sessionId);
        $this->assertSame('ended', $session->status);
        $this->assertTrue($session->actual_end_at->equalTo($session->scheduled_end_at));
        $this->assertSame(150000, (int) $session->total_amount);
        $this->assertSame(1, Transaction::query()->where('session_id', $sessionId)->count());

        $roomShow = $this->withHeaders($headers)->getJson("/api/local/rooms/{$room->id}");
        $roomShow->assertJsonPath('status', 'available');
    }

    public function test_prepaid_idempotency_replay_and_cross_operation_rejections(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();
        $owner = $this->makeOwner();
        $baseHeaders = $this->apiHeaders($owner);
        $startHeaders = array_merge($baseHeaders, ['Idempotency-Key' => 'idem-start-1']);
        $extendHeaders = array_merge($baseHeaders, ['Idempotency-Key' => 'idem-extend-1']);
        $endHeaders = array_merge($baseHeaders, ['Idempotency-Key' => 'idem-end-1']);
        $room = $this->makeRoom(['hourly_rate' => 150000]);
        $roomB = $this->makeRoom(['hourly_rate' => 150000]);

        $payload = [
            'room_id' => $room->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ];

        $first = $this->withHeaders($startHeaders)->postJson('/api/local/sessions/start', $payload);
        $first->assertCreated();
        $sessionId = $first->json('session.id');
        $startTransactionId = $first->json('transaction.id');

        $replay = $this->withHeaders($startHeaders)->postJson('/api/local/sessions/start', $payload);
        $replay->assertCreated();
        $replay->assertJsonPath('session.id', $sessionId);
        $replay->assertJsonPath('transaction.id', $startTransactionId);

        $this->assertSame(1, KaraokeSession::query()->count());
        $this->assertSame(1, Transaction::query()->count());

        $crossRoom = $this->withHeaders($startHeaders)->postJson('/api/local/sessions/start', [
            'room_id' => $roomB->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($crossRoom, 422, 'operation_rejected');
        $crossRoom->assertJsonStructure(['errors' => ['idempotency_key']]);

        $extend = $this->withHeaders($extendHeaders)->postJson("/api/local/sessions/{$sessionId}/extend", [
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $extend->assertOk();
        $extendTransactionId = $extend->json('transaction.id');

        $extendReplay = $this->withHeaders($extendHeaders)->postJson("/api/local/sessions/{$sessionId}/extend", [
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $extendReplay->assertOk();
        $extendReplay->assertJsonPath('transaction.id', $extendTransactionId);

        $this->assertSame(2, Transaction::query()->count());

        $sessionB = $this->withHeaders($baseHeaders)->postJson('/api/local/sessions/start', [
            'room_id' => $roomB->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ])->assertCreated()->json('session.id');

        $crossSession = $this->withHeaders($extendHeaders)->postJson("/api/local/sessions/{$sessionB}/extend", [
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($crossSession, 422, 'operation_rejected');
        $crossSession->assertJsonStructure(['errors' => ['idempotency_key']]);

        $wrongOperation = $this->withHeaders($extendHeaders)->postJson("/api/local/sessions/{$sessionId}/end", []);
        $this->assertErrorEnvelope($wrongOperation, 422, 'operation_rejected');
        $wrongOperation->assertJsonStructure(['errors' => ['idempotency_key']]);

        $end = $this->withHeaders($endHeaders)->postJson("/api/local/sessions/{$sessionId}/end", []);
        $end->assertOk();
        $end->assertJsonPath('session.status', 'ended');
        $end->assertJsonMissingPath('transaction');

        $endReplay = $this->withHeaders($endHeaders)->postJson("/api/local/sessions/{$sessionId}/end", []);
        $this->assertErrorEnvelope($endReplay, 422, 'operation_rejected');

        // Start A + extend A + start B; prepaid ends never add a transaction.
        $this->assertSame(3, Transaction::query()->count());
        $this->assertSame(1, Transaction::query()->where('session_id', $sessionB)->count());
    }

    public function test_manual_payment_rejected_for_prepaid_session(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();
        $owner = $this->makeOwner();
        $headers = $this->apiHeaders($owner);
        $room = $this->makeRoom(['hourly_rate' => 150000]);

        $sessionId = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ])->assertCreated()->json('session.id');

        $this->travelTo($base->copy()->addMinutes(61));
        $this->artisan('sessions:expire')->assertExitCode(0);

        $payment = $this->withHeaders($headers)->postJson('/api/local/transactions', [
            'session_id' => $sessionId,
            'payment_method' => 'cash',
            'cash_received' => 150000,
        ]);
        $this->assertErrorEnvelope($payment, 422, 'operation_rejected');

        $this->assertSame(1, Transaction::query()->where('session_id', $sessionId)->count());
    }

    public function test_warning_command_fires_once_per_session_window(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();
        $room = $this->makeRoom(['name' => 'Ruang Warning']);
        $session = $this->makeActiveSession($room, null, 60);
        $room2 = $this->makeRoom(['name' => 'Ruang Jauh']);
        $session2 = $this->makeActiveSession($room2, null, 120);

        $this->travelTo($base->copy()->addMinutes(55));
        Event::fake([SessionWarning::class]);

        $this->artisan('sessions:warning')->assertExitCode(0);

        Event::assertDispatched(SessionWarning::class, function (SessionWarning $event) use ($room, $session) {
            return $event->roomId === $room->id
                && $event->sessionId === $session->id
                && $event->remainingSeconds === 300
                && str_contains($event->message, '5 menit');
        });
        Event::assertDispatchedTimes(SessionWarning::class, 1);

        $this->assertNotNull($session->fresh()->warning_sent_at);
        $this->assertNull($session2->fresh()->warning_sent_at);

        $this->artisan('sessions:warning')->assertExitCode(0);
        Event::assertDispatchedTimes(SessionWarning::class, 1);
    }
}
