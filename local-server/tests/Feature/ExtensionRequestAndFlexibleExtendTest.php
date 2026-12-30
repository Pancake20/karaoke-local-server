<?php

namespace Tests\Feature;

use App\Events\ExtensionRequestChanged;
use App\Events\RoomStateChanged;
use App\Events\SiteMonitoringChanged;
use App\Models\Device;
use App\Models\LocalAuditLog;
use App\Models\SessionExtensionRequest;
use App\Models\Transaction;
use App\Services\CloudSyncService;
use Illuminate\Support\Facades\Event;
use Tests\TestCase;

class ExtensionRequestAndFlexibleExtendTest extends TestCase
{
    public function test_tablet_extension_request_lifecycle_single_pending_cap_and_approval(): void
    {
        Event::fake([ExtensionRequestChanged::class, RoomStateChanged::class, SiteMonitoringChanged::class]);
        $base = now()->startOfDay()->addHours(14);
        $this->travelTo($base);
        $this->installLicense();

        $cashier = $this->makeCashier();
        $cashierHeaders = $this->apiHeaders($cashier);
        $room = $this->makeRoom(['name' => 'Suite 1', 'hourly_rate' => 120000]);
        $tabletToken = $this->makeDeviceToken($room, Device::TYPE_TABLET);
        $roomClientToken = $this->makeDeviceToken($room, Device::TYPE_ROOM_CLIENT);

        // No active session -> rejected
        $this->assertErrorEnvelope(
            $this->withHeaders($this->deviceHeaders($tabletToken))->postJson('/api/local/room/extension-requests', [
                'duration_minutes' => 30,
            ]),
            422,
            'operation_rejected',
        );

        $sessionId = $this->withHeaders($cashierHeaders)->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ])->assertCreated()->json('session.id');

        // room_client forbidden
        $this->assertErrorEnvelope(
            $this->withHeaders($this->deviceHeaders($roomClientToken))->postJson('/api/local/room/extension-requests', [
                'duration_minutes' => 30,
            ]),
            403,
            'forbidden',
        );

        // Invalid minutes rejected (only 30, 60, 90, 120 allowed)
        $this->assertErrorEnvelope(
            $this->withHeaders($this->deviceHeaders($tabletToken))->postJson('/api/local/room/extension-requests', [
                'duration_minutes' => 45,
            ]),
            422,
            'validation_error',
        );

        // Valid +30 min request
        $req1 = $this->withHeaders($this->deviceHeaders($tabletToken))
            ->postJson('/api/local/room/extension-requests', [
                'duration_minutes' => 30,
                'note' => 'Lanjut nyanyi',
            ]);
        $req1->assertCreated();
        $req1->assertJsonPath('duration_minutes', 30);
        $req1->assertJsonPath('estimated_amount', 60000);
        $req1->assertJsonPath('status', 'pending');
        $req1Id = $req1->json('id');

        // Duplicate pending request on same room -> 409 conflict
        $dup = $this->withHeaders($this->deviceHeaders($tabletToken))
            ->postJson('/api/local/room/extension-requests', [
                'duration_minutes' => 60,
            ]);
        $this->assertErrorEnvelope($dup, 409, 'operation_rejected');

        // Cashier rejects with reason -> guest can submit again
        $this->withHeaders($cashierHeaders)
            ->postJson("/api/local/extension-requests/{$req1Id}/reject", [
                'reason' => 'Sudah ada reservasi berikutnya',
            ])
            ->assertOk()
            ->assertJsonPath('status', 'rejected')
            ->assertJsonPath('rejection_reason', 'Sudah ada reservasi berikutnya');

        // Guest submits a new +60 min request
        $req2Id = $this->withHeaders($this->deviceHeaders($tabletToken))
            ->postJson('/api/local/room/extension-requests', [
                'duration_minutes' => 60,
            ])->assertCreated()->json('id');

        // Cashier approves as open bill (no payment_method -> settled at checkout)
        $approve = $this->withHeaders($cashierHeaders)
            ->postJson("/api/local/extension-requests/{$req2Id}/approve", []);
        $approve->assertOk();
        $approve->assertJsonPath('request.status', 'approved');
        $approve->assertJsonPath('session.duration_minutes', 120);
        $approve->assertJsonPath('session.paid_duration_minutes', 120);
        $approve->assertJsonPath('session.scheduled_end_at', $base->copy()->addMinutes(120)->toIso8601String());
        $approve->assertJsonPath('session.extension_unpaid_amount', 120000);

        Event::assertDispatched(RoomStateChanged::class, fn (RoomStateChanged $e) => $e->reason === 'session.extended');
        Event::assertDispatched(ExtensionRequestChanged::class);

        // Room state reflects updated bill and timer
        $state = $this->withHeaders($this->deviceHeaders($tabletToken))
            ->getJson('/api/local/room/state')
            ->assertOk();
        $state->assertJsonPath('session_bill.initial_duration_minutes', 60);
        $state->assertJsonPath('session_bill.paid_extension_minutes', 60);
        $state->assertJsonPath('session_bill.room_total_amount', 240000);
        $state->assertJsonPath('session_bill.extension_unpaid_amount', 120000);

        // Checkout settles open-bill extension
        $checkout = $this->withHeaders($cashierHeaders)
            ->postJson("/api/local/sessions/{$sessionId}/end", [
                'payment_method' => 'qris_static',
            ]);
        $checkout->assertOk();
        $checkout->assertJsonPath('transaction.amount', 120000);
        $this->assertSame(0, SessionExtensionRequest::query()->where('status', 'pending')->count());
    }

    public function test_flexible_extend_cashier_vs_owner_paid_and_owner_silent_free_mode(): void
    {
        Event::fake([RoomStateChanged::class, SiteMonitoringChanged::class]);
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();

        $owner = $this->makeOwner();
        $cashier = $this->makeCashier();
        $ownerHeaders = $this->apiHeaders($owner);
        $cashierHeaders = $this->apiHeaders($cashier);

        $room = $this->makeRoom(['name' => 'VIP 3', 'hourly_rate' => 120000]);
        $tabletToken = $this->makeDeviceToken($room, Device::TYPE_TABLET);

        $sessionId = $this->withHeaders($cashierHeaders)->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ])->assertCreated()->json('session.id');

        // Cashier can extend +30 min (paid)
        $cashierExt = $this->withHeaders($cashierHeaders)->postJson("/api/local/sessions/{$sessionId}/extend", [
            'duration_minutes' => 30,
            'payment_method' => 'transfer',
        ]);
        $cashierExt->assertOk();
        $cashierExt->assertJsonPath('session.duration_minutes', 90);
        $cashierExt->assertJsonPath('session.paid_duration_minutes', 90);
        $cashierExt->assertJsonPath('transaction.amount', 60000);

        // Cashier rejected on non-30 multiples (45) and on free mode (403)
        $this->assertErrorEnvelope(
            $this->withHeaders($cashierHeaders)->postJson("/api/local/sessions/{$sessionId}/extend", [
                'duration_minutes' => 45,
                'payment_method' => 'transfer',
            ]),
            422,
            'validation_error',
        );
        $this->assertErrorEnvelope(
            $this->withHeaders($cashierHeaders)->postJson("/api/local/sessions/{$sessionId}/extend", [
                'duration_minutes' => 30,
                'mode' => 'free',
            ]),
            403,
            'forbidden',
        );

        // Owner paid mode with free-form 45 minutes (prorata: 120000 * 45 / 60 = 90000)
        $auditCountBeforePaid = LocalAuditLog::query()->count();
        $ownerPaid = $this->withHeaders($ownerHeaders)->postJson("/api/local/sessions/{$sessionId}/extend", [
            'duration_minutes' => 45,
            'mode' => 'paid',
            'payment_method' => 'qris_static',
        ]);
        $ownerPaid->assertOk();
        $ownerPaid->assertJsonPath('session.duration_minutes', 135);
        $ownerPaid->assertJsonPath('session.paid_duration_minutes', 135);
        $ownerPaid->assertJsonPath('transaction.amount', 90000);
        $this->assertGreaterThan($auditCountBeforePaid, LocalAuditLog::query()->count());

        // Owner FREE / compensation mode (20 minutes, Rp 0, ZERO audit log, hidden from bill, excluded from sold hours)
        $auditCountBeforeFree = LocalAuditLog::query()->count();
        $txCountBeforeFree = Transaction::query()->count();
        $totalAmountBeforeFree = $ownerPaid->json('session.total_amount');

        $ownerFree = $this->withHeaders($ownerHeaders)->postJson("/api/local/sessions/{$sessionId}/extend", [
            'duration_minutes' => 20,
            'mode' => 'free',
        ]);
        $ownerFree->assertOk();
        $ownerFree->assertJsonPath('mode', 'free');
        $ownerFree->assertJsonPath('added_minutes', 20);
        $ownerFree->assertJsonPath('session.duration_minutes', 155);
        $ownerFree->assertJsonPath('session.paid_duration_minutes', 135);
        $ownerFree->assertJsonPath('session.total_amount', $totalAmountBeforeFree);
        $ownerFree->assertJsonPath('session.scheduled_end_at', $base->copy()->addMinutes(155)->toIso8601String());
        $ownerFree->assertJsonMissingPath('transaction');
        $ownerFree->assertJsonMissingPath('receipt');

        // Strictly zero new audit logs & zero new transactions!
        $this->assertSame($auditCountBeforeFree, LocalAuditLog::query()->count());
        $this->assertSame($txCountBeforeFree, Transaction::query()->count());

        // Cloud sync unsynced audit logs also have ZERO mention of free extension
        $unsynced = app(CloudSyncService::class)->unsyncedAuditLogs(100);
        foreach ($unsynced as $entry) {
            $this->assertNotSame('free', $entry['details']['mode'] ?? null);
        }

        // Tablet bill hides the free 20 minutes completely (initial 60 + paid extensions 30 + 45 = 135)
        $state = $this->withHeaders($this->deviceHeaders($tabletToken))
            ->getJson('/api/local/room/state')
            ->assertOk();
        $state->assertJsonPath('session_bill.initial_duration_minutes', 60);
        $state->assertJsonPath('session_bill.paid_extension_minutes', 75);
        $state->assertJsonPath('session_bill.room_total_amount', 270000);
        $this->assertCount(2, $state->json('session_bill.extensions'));

        // Dashboard sold hours counts ONLY 135 paid minutes (2.25 hours), NOT 155!
        $dash = $this->withHeaders($ownerHeaders)->getJson('/api/local/dashboard')->assertOk();
        $dash->assertJsonPath('stats.total_sold_minutes', 135);
        $dash->assertJsonPath('stats.total_sold_hours', 2.25);
    }
}
