<?php

namespace Tests\Feature;

use App\Models\Device;
use App\Models\SiteBranding;
use App\Models\Transaction;
use Illuminate\Support\Str;
use Tests\TestCase;

class TransactionsReportsUsersTest extends TestCase
{
    public function test_transactions_list_filters_show_receipt_and_print(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();
        $cashier = $this->makeCashier(['name' => 'Kasir Satu']);
        $headers = $this->apiHeaders($cashier);
        $roomCash = $this->makeRoom(['name' => 'Alpha', 'hourly_rate' => 75000]);
        $roomTransfer = $this->makeRoom(['name' => 'Beta', 'hourly_rate' => 60000]);

        $cashStart = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $roomCash->id,
            'duration_minutes' => 60,
            'payment_method' => 'cash',
            'cash_received' => 100000,
        ]);
        $cashStart->assertCreated();
        $session1 = $cashStart->json('session.id');
        $cashTransactionId = $cashStart->json('transaction.id');
        $cashReceiptNumber = $cashStart->json('transaction.receipt_number');

        $this->travelTo($base->copy()->addMinutes(60));
        $this->withHeaders($headers)->postJson("/api/local/sessions/{$session1}/end", [])->assertOk();

        $session2 = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $roomTransfer->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ])->assertCreated()->json('session.id');
        $this->withHeaders($headers)->postJson("/api/local/sessions/{$session2}/end", [])->assertOk();

        $list = $this->withHeaders($headers)->getJson('/api/local/transactions');
        $list->assertOk();
        $list->assertJsonMissingPath('data');
        $list->assertJsonCount(2);
        $list->assertJsonStructure([
            '*' => [
                'id', 'session_id', 'room_id', 'room_name', 'amount', 'payment_method',
                'receipt_number', 'paid_at', 'cashier_id', 'cashier_name', 'cash_received',
                'change', 'note', 'is_prepaid', 'billing_minutes', 'period_start_at', 'period_end_at',
            ],
        ]);

        $cash = $this->withHeaders($headers)->getJson('/api/local/transactions?payment_method=cash');
        $cash->assertOk();
        $this->assertCount(1, $cash->json());
        $cash->assertJsonPath('0.payment_method', 'cash');
        $cash->assertJsonPath('0.amount', 75000);
        $cash->assertJsonPath('0.change', 25000);

        $qris = $this->withHeaders($headers)->getJson('/api/local/transactions?payment_method=qris_static');
        $qris->assertOk();
        $this->assertCount(0, $qris->json());

        $roomFilter = $this->withHeaders($headers)->getJson('/api/local/transactions?room_id='.$roomCash->id);
        $roomFilter->assertOk();
        $this->assertCount(1, $roomFilter->json());
        $roomFilter->assertJsonPath('0.room_id', $roomCash->id);

        $dateFilter = $this->withHeaders($headers)->getJson(
            '/api/local/transactions?from='.$base->toDateString().'&to='.$base->toDateString()
        );
        $dateFilter->assertOk();
        $this->assertCount(2, $dateFilter->json());

        $limit = $this->withHeaders($headers)->getJson('/api/local/transactions?limit=1');
        $limit->assertOk();
        $this->assertCount(1, $limit->json());

        $show = $this->withHeaders($headers)->getJson("/api/local/transactions/{$cashTransactionId}");
        $show->assertOk();
        $show->assertJsonPath('id', $cashTransactionId);
        $show->assertJsonPath('receipt_number', $cashReceiptNumber);

        $receipt = $this->withHeaders($headers)->getJson("/api/local/transactions/{$cashTransactionId}/receipt");
        $receipt->assertOk();
        $receipt->assertJsonMissingPath('data');
        $receipt->assertJsonStructure([
            'site_name', 'receipt_number', 'room_name', 'cashier_name', 'started_at_label',
            'ended_at_label', 'duration_label', 'rate_label', 'amount', 'amount_label',
            'payment_method', 'payment_method_label', 'cash_received_label', 'change_label',
            'note', 'printed_at_label', 'is_prepaid', 'billing_minutes', 'billing_label',
        ]);
        $receipt->assertJsonPath('receipt_number', $cashReceiptNumber);
        $receipt->assertJsonPath('room_name', 'Alpha');
        $receipt->assertJsonPath('cashier_name', 'Kasir Satu');
        $receipt->assertJsonPath('duration_label', '1 jam');
        $receipt->assertJsonPath('amount_label', 'Rp 75.000');
        $receipt->assertJsonPath('payment_method_label', 'Tunai');
        $receipt->assertJsonPath('cash_received_label', 'Rp 100.000');
        $receipt->assertJsonPath('change_label', 'Rp 25.000');
        $receipt->assertJsonPath('is_prepaid', true);
        $receipt->assertJsonPath('billing_minutes', 60);
        $receipt->assertJsonPath('billing_label', 'Pembayaran di Muka');

        $print = $this->withHeaders($headers)
            ->get("/api/local/transactions/{$cashTransactionId}/print?width=58");
        $print->assertOk();
        $print->assertSee($cashReceiptNumber);
        $print->assertSee('58mm');
        $print->assertSee('Rp 75.000', false);

        $missing = $this->withHeaders($headers)->getJson('/api/local/transactions/'.Str::uuid());
        $this->assertErrorEnvelope($missing, 404, 'not_found');
    }

    public function test_manual_transaction_creation_for_auto_ended_session_and_rejections(): void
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
        $this->assertSame(0, Transaction::query()->count());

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
        $missing->assertJsonStructure(['errors' => ['session_id']]);
    }

    public function test_manual_transaction_idempotency_key_replays_original_response(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();
        $owner = $this->makeOwner();
        $headers = array_merge($this->apiHeaders($owner), ['Idempotency-Key' => 'idem-pay-1']);
        $room = $this->makeRoom();

        $session = $this->makeActiveSession($room, $owner, 60);

        $this->travelTo($base->copy()->addMinutes(61));
        $this->artisan('sessions:expire')->assertExitCode(0);

        $first = $this->withHeaders($headers)->postJson('/api/local/transactions', [
            'session_id' => $session->id,
            'payment_method' => 'transfer',
            'amount' => 75000,
        ]);
        $first->assertCreated();
        $transactionId = $first->json('transaction.id');
        $receiptNumber = $first->json('transaction.receipt_number');

        $second = $this->withHeaders($headers)->postJson('/api/local/transactions', [
            'session_id' => $session->id,
            'payment_method' => 'transfer',
            'amount' => 99000,
        ]);
        $second->assertCreated();
        $second->assertJsonPath('transaction.id', $transactionId);
        $second->assertJsonPath('transaction.amount', 75000);
        $second->assertJsonPath('transaction.receipt_number', $receiptNumber);
        $second->assertJsonPath('session.id', $session->id);
        $second->assertJsonPath('session.status', 'ended');

        $this->assertSame(1, Transaction::query()->count());
    }

    public function test_manual_transaction_idempotency_key_rejected_for_another_session(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();
        $owner = $this->makeOwner();
        $headers = $this->apiHeaders($owner);
        $idempotentHeaders = array_merge($headers, ['Idempotency-Key' => 'idem-pay-cross']);
        $room = $this->makeRoom();

        $sessionA = $this->makeActiveSession($room, $owner, 60);

        $this->travelTo($base->copy()->addMinutes(61));
        $this->artisan('sessions:expire')->assertExitCode(0);

        $payment = $this->withHeaders($idempotentHeaders)->postJson('/api/local/transactions', [
            'session_id' => $sessionA->id,
            'payment_method' => 'transfer',
            'amount' => 75000,
        ]);
        $payment->assertCreated();

        $sessionB = $this->makeActiveSession($room, $owner, 60);

        $this->travelTo($base->copy()->addMinutes(122));
        $this->artisan('sessions:expire')->assertExitCode(0);

        $this->assertDatabaseHas('karaoke_sessions', ['id' => $sessionB->id, 'status' => 'ended']);
        $this->assertDatabaseMissing('transactions', ['session_id' => $sessionB->id]);

        $rejected = $this->withHeaders($idempotentHeaders)->postJson('/api/local/transactions', [
            'session_id' => $sessionB->id,
            'payment_method' => 'transfer',
            'amount' => 50000,
        ]);
        $this->assertErrorEnvelope($rejected, 422, 'operation_rejected');
        $rejected->assertJsonStructure(['errors' => ['idempotency_key']]);

        $this->assertSame(1, Transaction::query()->count());
        $this->assertDatabaseMissing('transactions', ['session_id' => $sessionB->id]);
    }

    public function test_reports_group_by_room_and_cashier_filters_and_rbac(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();
        $owner = $this->makeOwner();
        $ownerHeaders = $this->apiHeaders($owner);
        $cashierA = $this->makeCashier(['name' => 'Kasir A']);
        $cashierB = $this->makeCashier(['name' => 'Kasir B']);
        $headersA = $this->apiHeaders($cashierA);
        $headersB = $this->apiHeaders($cashierB);

        $roomA = $this->makeRoom(['name' => 'Alpha', 'hourly_rate' => 80000]);
        $roomB = $this->makeRoom(['name' => 'Beta', 'hourly_rate' => 60000]);

        $sessionA = $this->withHeaders($headersA)->postJson('/api/local/sessions/start', [
            'room_id' => $roomA->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ])->assertCreated()->json('session.id');
        $this->travelTo($base->copy()->addMinutes(60));
        $this->withHeaders($headersA)->postJson("/api/local/sessions/{$sessionA}/end", [])->assertOk();

        $sessionB = $this->withHeaders($headersB)->postJson('/api/local/sessions/start', [
            'room_id' => $roomB->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ])->assertCreated()->json('session.id');
        $this->withHeaders($headersB)->postJson("/api/local/sessions/{$sessionB}/end", [])->assertOk();

        $report = $this->withHeaders($ownerHeaders)->getJson('/api/local/reports');
        $report->assertOk();
        $report->assertJsonMissingPath('data');
        $report->assertJsonStructure([
            'from', 'to', 'group_by',
            'rows' => ['*' => ['key', 'room_id', 'label', 'sessions', 'transactions', 'revenue']],
            'totals' => ['sessions', 'transactions', 'revenue'],
        ]);
        $report->assertJsonPath('group_by', 'room');
        $report->assertJsonPath('from', $base->copy()->startOfMonth()->toDateString());
        $report->assertJsonPath('to', $base->toDateString());
        $report->assertJsonPath('totals.sessions', 2);
        $report->assertJsonPath('totals.transactions', 2);
        $report->assertJsonPath('totals.revenue', 140000);
        $rows = collect($report->json('rows'))->keyBy('label');
        $this->assertCount(2, $rows);
        $this->assertSame($roomA->id, $rows['Alpha']['room_id']);
        $this->assertSame(1, $rows['Alpha']['sessions']);
        $this->assertSame(1, $rows['Alpha']['transactions']);
        $this->assertSame(80000, $rows['Alpha']['revenue']);
        $this->assertSame(60000, $rows['Beta']['revenue']);

        $byCashier = $this->withHeaders($ownerHeaders)->getJson('/api/local/reports?group_by=cashier');
        $byCashier->assertOk();
        $byCashier->assertJsonPath('group_by', 'cashier');
        $cashierRows = collect($byCashier->json('rows'))->keyBy('label');
        $this->assertCount(2, $cashierRows);
        $this->assertSame($cashierA->id, $cashierRows['Kasir A']['cashier_id']);
        $this->assertSame(80000, $cashierRows['Kasir A']['revenue']);
        $this->assertSame($cashierB->id, $cashierRows['Kasir B']['cashier_id']);
        $this->assertSame(60000, $cashierRows['Kasir B']['revenue']);

        $emptyRange = $this->withHeaders($ownerHeaders)
            ->getJson('/api/local/reports?from=2020-01-01&to=2020-01-02');
        $emptyRange->assertOk();
        $emptyRange->assertJsonPath('from', '2020-01-01');
        $emptyRange->assertJsonPath('to', '2020-01-02');
        $emptyRange->assertJsonPath('totals.sessions', 0);
        $emptyRange->assertJsonPath('totals.transactions', 0);
        $emptyRange->assertJsonPath('totals.revenue', 0);
        $this->assertCount(0, $emptyRange->json('rows'));

        $invalid = $this->withHeaders($ownerHeaders)->getJson('/api/local/reports?group_by=product');
        $this->assertErrorEnvelope($invalid, 422, 'validation_error');
        $invalid->assertJsonStructure(['errors' => ['group_by']]);

        $forbidden = $this->withHeaders($headersA)->getJson('/api/local/reports');
        $this->assertErrorEnvelope($forbidden, 403, 'forbidden');
    }

    public function test_users_crud_validation_rbac_deactivation_and_protections(): void
    {
        $owner = $this->makeOwner(['name' => 'Owner Utama']);
        $cashier = $this->makeCashier(['name' => 'Kasir Biasa']);
        $headers = $this->apiHeaders($owner);
        $cashierHeaders = $this->apiHeaders($cashier);

        $create = $this->withHeaders($headers)->postJson('/api/local/users', [
            'name' => 'Kasir Baru',
            'email' => 'baru@example.test',
            'password' => 'rahasia123',
            'role' => 'cashier',
        ]);
        $create->assertCreated();
        $create->assertJsonMissingPath('data');
        $create->assertJsonStructure(['id', 'name', 'email', 'role', 'is_active', 'created_at']);
        $create->assertJsonPath('email', 'baru@example.test');
        $create->assertJsonPath('role', 'cashier');
        $create->assertJsonPath('is_active', true);
        $create->assertJsonMissingPath('password');
        $newUserId = $create->json('id');

        $dupe = $this->withHeaders($headers)->postJson('/api/local/users', [
            'name' => 'Duplikat',
            'email' => 'baru@example.test',
            'password' => 'rahasia123',
            'role' => 'cashier',
        ]);
        $this->assertErrorEnvelope($dupe, 422, 'validation_error');
        $dupe->assertJsonStructure(['errors' => ['email']]);

        $shortPass = $this->withHeaders($headers)->postJson('/api/local/users', [
            'name' => 'Pendek',
            'email' => 'pendek@example.test',
            'password' => '123',
            'role' => 'cashier',
        ]);
        $this->assertErrorEnvelope($shortPass, 422, 'validation_error');
        $shortPass->assertJsonStructure(['errors' => ['password']]);

        $badRole = $this->withHeaders($headers)->postJson('/api/local/users', [
            'name' => 'Role Salah',
            'email' => 'role@example.test',
            'password' => 'rahasia123',
            'role' => 'admin',
        ]);
        $this->assertErrorEnvelope($badRole, 422, 'validation_error');
        $badRole->assertJsonStructure(['errors' => ['role']]);

        $list = $this->withHeaders($headers)->getJson('/api/local/users');
        $list->assertOk();
        $list->assertJsonMissingPath('data');
        $this->assertCount(3, $list->json());

        $show = $this->withHeaders($headers)->getJson("/api/local/users/{$newUserId}");
        $show->assertOk();
        $show->assertJsonPath('id', $newUserId);

        $update = $this->withHeaders($headers)->patchJson("/api/local/users/{$newUserId}", [
            'name' => 'Kasir Diubah',
            'email' => 'BARU@example.test',
        ]);
        $update->assertOk();
        $update->assertJsonPath('name', 'Kasir Diubah');
        $update->assertJsonPath('email', 'baru@example.test');

        $cashierList = $this->withHeaders($cashierHeaders)->getJson('/api/local/users');
        $this->assertErrorEnvelope($cashierList, 403, 'forbidden');

        $cashierCreate = $this->withHeaders($cashierHeaders)->postJson('/api/local/users', [
            'name' => 'Nope',
            'email' => 'nope@example.test',
            'password' => 'rahasia123',
            'role' => 'cashier',
        ]);
        $this->assertErrorEnvelope($cashierCreate, 403, 'forbidden');

        $newUser = \App\Models\User::query()->findOrFail($newUserId);
        $newUserToken = $this->tokenFor($newUser);
        $this->withHeaders(['Authorization' => 'Bearer '.$newUserToken, 'Accept' => 'application/json'])->getJson('/api/local/me')->assertOk();

        $deactivate = $this->withHeaders($headers)->patchJson("/api/local/users/{$newUserId}", [
            'is_active' => false,
        ]);
        $deactivate->assertOk();
        $deactivate->assertJsonPath('is_active', false);
        $this->assertSame(0, $newUser->tokens()->count());

        $this->app['auth']->forgetGuards();
        $revoked = $this->withHeaders(['Authorization' => 'Bearer '.$newUserToken, 'Accept' => 'application/json'])->getJson('/api/local/me');
        $this->assertErrorEnvelope($revoked, 401, 'unauthenticated');

        $loginInactive = $this->postJson('/api/local/login', [
            'email' => 'baru@example.test',
            'password' => 'rahasia123',
        ]);
        $this->assertErrorEnvelope($loginInactive, 403, 'account_disabled');

        $lastOwnerDemote = $this->withHeaders($headers)->patchJson("/api/local/users/{$owner->id}", [
            'role' => 'cashier',
        ]);
        $this->assertErrorEnvelope($lastOwnerDemote, 422, 'last_owner');

        $lastOwnerDeactivate = $this->withHeaders($headers)->patchJson("/api/local/users/{$owner->id}", [
            'is_active' => false,
        ]);
        $this->assertErrorEnvelope($lastOwnerDeactivate, 422, 'last_owner');

        $deleteHistoryUser = $this->makeCashier();
        $room = $this->makeRoom();
        $this->makeActiveSession($room, $deleteHistoryUser);
        $withHistory = $this->withHeaders($headers)->deleteJson("/api/local/users/{$deleteHistoryUser->id}");
        $this->assertErrorEnvelope($withHistory, 409, 'operation_rejected');

        $selfDelete = $this->withHeaders($headers)->deleteJson("/api/local/users/{$owner->id}");
        $this->assertErrorEnvelope($selfDelete, 422, 'cannot_delete_self');

        $cleanDelete = $this->withHeaders($headers)->deleteJson("/api/local/users/{$newUserId}");
        $cleanDelete->assertOk();
        $cleanDelete->assertJsonPath('deleted', true);
        $cleanDelete->assertJsonPath('id', $newUserId);
        $this->assertNull(\App\Models\User::query()->find($newUserId));
    }

    public function test_audit_logs_owner_only_list_filter_and_pagination(): void
    {
        $this->installLicense(['max_rooms' => 4]);
        $owner = $this->makeOwner(['name' => 'Owner Audit']);
        $cashier = $this->makeCashier();
        $headers = $this->apiHeaders($owner);
        $cashierHeaders = $this->apiHeaders($cashier);

        $type = $this->withHeaders($headers)->postJson('/api/local/room-types', [
            'name' => 'Khusus',
            'hourly_rate' => 50000,
        ])->assertCreated()->json('id');

        $room = $this->withHeaders($headers)->postJson('/api/local/rooms', [
            'name' => 'Ruang Audit',
            'room_type_id' => $type,
        ])->assertCreated()->json('id');

        $list = $this->withHeaders($headers)->getJson('/api/local/audit-logs');
        $list->assertOk();
        $list->assertJsonMissingPath('data');
        $list->assertJsonStructure([
            '*' => ['id', 'user_id', 'actor_name', 'action', 'details', 'occurred_at', 'synced_to_cloud_at'],
        ]);
        $actions = array_column($list->json(), 'action');
        $this->assertContains('room.created', $actions);
        $this->assertContains('room_type.created', $actions);

        $filtered = $this->withHeaders($headers)->getJson('/api/local/audit-logs?action=room.created');
        $filtered->assertOk();
        $this->assertCount(1, $filtered->json());
        $filtered->assertJsonPath('0.action', 'room.created');
        $filtered->assertJsonPath('0.actor_name', 'Owner Audit');
        $filtered->assertJsonPath('0.user_id', $owner->id);
        $filtered->assertJsonPath('0.details.room_id', $room);
        $filtered->assertJsonPath('0.synced_to_cloud_at', null);

        $paged = $this->withHeaders($headers)->getJson('/api/local/audit-logs?per_page=1&page=1');
        $paged->assertOk();
        $paged->assertJsonStructure([
            'data',
            'meta' => ['current_page', 'per_page', 'total', 'last_page'],
        ]);
        $this->assertCount(1, $paged->json('data'));
        $this->assertSame(1, $paged->json('meta.current_page'));
        $this->assertSame(1, $paged->json('meta.per_page'));
        $this->assertGreaterThanOrEqual(2, $paged->json('meta.total'));

        $forbidden = $this->withHeaders($cashierHeaders)->getJson('/api/local/audit-logs');
        $this->assertErrorEnvelope($forbidden, 403, 'forbidden');
    }

    public function test_branding_public_get_owner_update_validation_and_room_state(): void
    {
        $this->installLicense();
        $this->setBranding(['site_name' => 'Awal']);
        $owner = $this->makeOwner();
        $cashier = $this->makeCashier();

        $public = $this->getJson('/api/local/branding');
        $public->assertOk();
        $public->assertJsonMissingPath('data');
        $public->assertJsonStructure(['site_name', 'tagline', 'logo_url', 'logo_type', 'primary_color', 'secondary_color', 'receipt_footer', 'theme', 'updated_at']);
        $public->assertJsonPath('site_name', 'Awal');
        $public->assertJsonPath('logo_type', 'image');
        $public->assertJsonPath('tagline', '');
        $public->assertJsonPath('logo_url', '');
        $public->assertJsonPath('primary_color', '#7C3AED');
        $public->assertJsonPath('secondary_color', '#22D3EE');
        $public->assertJsonPath('receipt_footer', '');

        $forbidden = $this->withHeaders($this->apiHeaders($cashier))->putJson('/api/local/branding', [
            'site_name' => 'Nope',
        ]);
        $this->assertErrorEnvelope($forbidden, 403, 'forbidden');

        $invalid = $this->withHeaders($this->apiHeaders($owner))->putJson('/api/local/branding', [
            'primary_color' => 'red',
        ]);
        $this->assertErrorEnvelope($invalid, 422, 'validation_error');
        $invalid->assertJsonStructure(['errors' => ['primary_color']]);

        $invalidSecondary = $this->withHeaders($this->apiHeaders($owner))->putJson('/api/local/branding', [
            'secondary_color' => 'cyan',
        ]);
        $this->assertErrorEnvelope($invalidSecondary, 422, 'validation_error');
        $invalidSecondary->assertJsonStructure(['errors' => ['secondary_color']]);

        $update = $this->withHeaders($this->apiHeaders($owner))->putJson('/api/local/branding', [
            'site_name' => 'Karaoke Harmoni',
            'tagline' => 'Nyanyi Seru',
            'logo_url' => 'https://cdn.example/logo.png',
            'logo_type' => 'video',
            'primary_color' => '#ff00aa',
            'secondary_color' => '#112233',
            'receipt_footer' => 'Terima kasih sudah berkaraoke',
            'theme' => ['mode' => 'dark'],
        ]);
        $update->assertOk();
        $update->assertJsonMissingPath('data');
        $update->assertJsonPath('site_name', 'Karaoke Harmoni');
        $update->assertJsonPath('tagline', 'Nyanyi Seru');
        $update->assertJsonPath('logo_url', 'https://cdn.example/logo.png');
        $update->assertJsonPath('logo_type', 'video');
        $update->assertJsonPath('primary_color', '#ff00aa');
        $update->assertJsonPath('secondary_color', '#112233');
        $update->assertJsonPath('receipt_footer', 'Terima kasih sudah berkaraoke');
        $update->assertJsonPath('theme.mode', 'dark');
        $this->assertNotEmpty($update->json('updated_at'));

        $stored = SiteBranding::query()->firstOrFail();
        $this->assertSame('Karaoke Harmoni', $stored->site_name);
        $this->assertSame('Nyanyi Seru', $stored->tagline);
        $this->assertSame('#ff00aa', $stored->primary_color);
        $this->assertSame('#112233', $stored->secondary_color);
        $this->assertSame('Terima kasih sudah berkaraoke', $stored->receipt_footer);

        $room = $this->makeRoom(['name' => 'Ruang Brand']);
        $token = $this->makeDeviceToken($room, Device::TYPE_ROOM_CLIENT);
        $state = $this->withHeaders($this->deviceHeaders($token))->getJson('/api/local/room/state');
        $state->assertOk();
        $state->assertJsonPath('branding.site_name', 'Karaoke Harmoni');
        $state->assertJsonPath('branding.tagline', 'Nyanyi Seru');
        $state->assertJsonPath('branding.primary_color', '#ff00aa');
        $state->assertJsonPath('branding.secondary_color', '#112233');
        $state->assertJsonPath('branding.receipt_footer', 'Terima kasih sudah berkaraoke');
        $state->assertJsonPath('branding.logo_type', 'video');
    }

    public function test_dashboard_stats_and_room_summaries(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense(['max_rooms' => 5]);
        $owner = $this->makeOwner();
        $cashier = $this->makeCashier();
        $headers = $this->apiHeaders($cashier);

        $available = $this->makeRoom(['name' => 'Dewi']);
        $occupied = $this->makeRoom(['name' => 'Arjuna']);
        $maintenance = $this->makeRoom(['name' => 'Bima', 'status' => 'maintenance']);
        $occupiedSession = $this->makeActiveSession($occupied, $cashier, 60);

        $endedRoom = $this->makeRoom(['name' => 'Cakra']);
        $endedSession = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $endedRoom->id,
            'duration_minutes' => 60,
            'payment_method' => 'cash',
            'cash_received' => 100000,
        ])->assertCreated()->json('session.id');

        $this->travelTo($base->copy()->addMinutes(30));
        $this->withHeaders($headers)->postJson("/api/local/sessions/{$endedSession}/end", [])->assertOk();

        $dashboard = $this->withHeaders($headers)->getJson('/api/local/dashboard');
        $dashboard->assertOk();
        $dashboard->assertJsonMissingPath('data');
        $dashboard->assertJsonStructure([
            'stats' => [
                'active_sessions', 'available_rooms', 'occupied_rooms',
                'maintenance_rooms', 'today_revenue', 'today_sessions', 'today_transactions',
            ],
            'rooms' => ['*' => [
                'id', 'name', 'room_type_name', 'hourly_rate', 'status', 'is_tablet_locked',
                'session', 'remaining_seconds', 'queue_count',
            ]],
            'license',
            'server_time',
        ]);

        $this->assertSame(
            [
                'active_sessions', 'available_rooms', 'occupied_rooms', 'maintenance_rooms',
                'today_revenue', 'today_sessions', 'today_transactions',
                'period_revenue', 'period_sessions', 'period_transactions',
                'total_sold_minutes', 'total_sold_hours',
            ],
            array_keys($dashboard->json('stats')),
        );
        $dashboard->assertJsonPath('stats.active_sessions', 1);
        $dashboard->assertJsonPath('stats.available_rooms', 2);
        $dashboard->assertJsonPath('stats.occupied_rooms', 1);
        $dashboard->assertJsonPath('stats.maintenance_rooms', 1);
        $dashboard->assertJsonPath('stats.today_revenue', 75000);
        $dashboard->assertJsonPath('stats.today_sessions', 2);
        $dashboard->assertJsonPath('stats.today_transactions', 1);
        $dashboard->assertJsonPath('stats.total_sold_minutes', 120);
        $dashboard->assertJsonPath('stats.total_sold_hours', 2);
        $dashboard->assertJsonPath('license.status', 'active');
        $this->assertStringEndsWith('+07:00', $dashboard->json('server_time'));

        $rooms = collect($dashboard->json('rooms'))->keyBy('name');
        $this->assertSame(['Arjuna', 'Bima', 'Cakra', 'Dewi'], $rooms->keys()->all());
        $this->assertSame($occupiedSession->id, $rooms['Arjuna']['session']['id']);
        $this->assertGreaterThan(0, $rooms['Arjuna']['remaining_seconds']);
        $this->assertSame(0, $rooms['Arjuna']['queue_count']);
        $this->assertSame('maintenance', $rooms['Bima']['status']);
        $this->assertNull($rooms['Bima']['session']);
        $this->assertSame('available', $rooms['Cakra']['status']);
        $this->assertNull($rooms['Cakra']['session']);
        $this->assertSame('available', $rooms['Dewi']['status']);
        $this->assertSame(0, $rooms['Dewi']['remaining_seconds']);

        $guest = $this->getJson('/api/local/dashboard');
        $this->assertErrorEnvelope($guest, 401, 'unauthenticated');
    }
}
