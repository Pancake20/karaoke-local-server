<?php

namespace Tests\Feature;

use App\Events\RoomStateChanged;
use App\Events\SiteMonitoringChanged;
use App\Events\WaitressCallChanged;
use App\Models\Device;
use App\Models\KaraokeSession;
use App\Models\LocalAuditLog;
use App\Models\WaitressCall;
use Illuminate\Contracts\Broadcasting\Broadcaster;
use Illuminate\Contracts\Broadcasting\ShouldBroadcast;
use Illuminate\Support\Facades\Broadcast;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Log;
use Mockery;
use Tests\TestCase;

class WaitressCallTest extends TestCase
{
    private function useReverb(): void
    {
        config([
            'broadcasting.default' => 'reverb',
            'broadcasting.connections.reverb.key' => 'test-key',
            'broadcasting.connections.reverb.secret' => 'test-secret',
            'broadcasting.connections.reverb.app_id' => 'test-app',
        ]);

        require base_path('routes/channels.php');
    }

    private function broadcastAuth(array $body, array $headers = [])
    {
        return $this->withHeaders($headers + ['Accept' => 'application/json'])
            ->postJson('/broadcasting/auth', $body);
    }

    public function test_tablet_can_call_waitress_and_pending_call_is_idempotent(): void
    {
        $this->installLicense();
        $room = $this->makeRoom(['name' => 'Ruang Melati']);
        $session = $this->makeActiveSession($room);
        $token = $this->makeDeviceToken($room, Device::TYPE_TABLET);
        $headers = $this->deviceHeaders($token);

        Event::fake([WaitressCallChanged::class]);

        $first = $this->withHeaders($headers)->postJson('/api/local/room/waitress-calls');
        $first->assertCreated();
        $first->assertJsonPath('room_id', $room->id);
        $first->assertJsonPath('room_name', 'Ruang Melati');
        $first->assertJsonPath('session_id', $session->id);
        $first->assertJsonPath('status', 'pending');
        $first->assertJsonPath('already_pending', false);
        $first->assertJsonPath('resolved_at', null);
        $first->assertJsonPath('resolution', null);
        $this->assertNotNull($first->json('requested_at'));
        $this->assertNotNull($first->json('device_id'));
        $callId = $first->json('id');

        $second = $this->withHeaders($headers)->postJson('/api/local/room/waitress-calls');
        $second->assertOk();
        $second->assertJsonPath('id', $callId);
        $second->assertJsonPath('already_pending', true);
        $second->assertJsonPath('status', 'pending');
        $this->assertSame(1, WaitressCall::query()->count());

        $audit = LocalAuditLog::query()->where('action', 'waitress.called')->sole();
        $this->assertSame('device:tablet', $audit->actor_name);
        $this->assertNull($audit->user_id);
        $this->assertSame($callId, $audit->details_json['waitress_call_id']);
        $this->assertSame($room->id, $audit->details_json['room_id']);
        $this->assertSame($session->id, $audit->details_json['session_id']);

        Event::assertDispatchedTimes(WaitressCallChanged::class, 1);
        Event::assertDispatched(WaitressCallChanged::class, function (WaitressCallChanged $event) use ($callId, $room) {
            $payload = $event->broadcastWith();

            return $event->action === 'called'
                && $event->call['id'] === $callId
                && $event->call['room_name'] === 'Ruang Melati'
                && $event->roomId === $room->id
                && $event->roomName === 'Ruang Melati'
                && $event->broadcastOn()[0]->name === 'private-site.waitress'
                && $event->broadcastAs() === 'waitress.call'
                && $payload['action'] === 'called'
                && $payload['call']['id'] === $callId
                && $payload['room'] === ['id' => $room->id, 'name' => 'Ruang Melati'];
        });
    }

    public function test_call_requires_active_session(): void
    {
        $this->installLicense();
        $room = $this->makeRoom();
        $token = $this->makeDeviceToken($room, Device::TYPE_TABLET);

        $response = $this->withHeaders($this->deviceHeaders($token))
            ->postJson('/api/local/room/waitress-calls');

        $this->assertErrorEnvelope($response, 422, 'operation_rejected');
        $this->assertSame(0, WaitressCall::query()->count());
    }

    public function test_call_is_rejected_for_room_client_locked_tablet_and_missing_token(): void
    {
        $this->installLicense();
        $room = $this->makeRoom();
        $this->makeActiveSession($room);
        $clientToken = $this->makeDeviceToken($room, Device::TYPE_ROOM_CLIENT);

        $clientResponse = $this->withHeaders($this->deviceHeaders($clientToken))
            ->postJson('/api/local/room/waitress-calls');
        $this->assertErrorEnvelope($clientResponse, 403, 'forbidden');

        $lockedRoom = $this->makeRoom(['is_tablet_locked' => true]);
        $this->makeActiveSession($lockedRoom);
        $lockedToken = $this->makeDeviceToken($lockedRoom, Device::TYPE_TABLET);

        $lockedResponse = $this->withHeaders($this->deviceHeaders($lockedToken))
            ->postJson('/api/local/room/waitress-calls');
        $this->assertErrorEnvelope($lockedResponse, 422, 'operation_rejected');

        $guestResponse = $this->postJson('/api/local/room/waitress-calls');
        $this->assertErrorEnvelope($guestResponse, 401, 'unauthenticated');

        $this->assertSame(0, WaitressCall::query()->count());
    }

    public function test_portal_list_requires_portal_user_filters_status_and_denies_device_tokens(): void
    {
        $this->installLicense();
        $owner = $this->makeOwner();
        $cashier = $this->makeCashier();
        $room = $this->makeRoom(['name' => 'Ruang Anggrek']);
        $session = $this->makeActiveSession($room);
        $tabletToken = $this->makeDeviceToken($room, Device::TYPE_TABLET);

        $created = $this->withHeaders($this->deviceHeaders($tabletToken))
            ->postJson('/api/local/room/waitress-calls');
        $created->assertCreated();
        $callId = $created->json('id');

        $deviceList = $this->withHeaders($this->deviceHeaders($tabletToken))
            ->getJson('/api/local/waitress-calls');
        $this->assertErrorEnvelope($deviceList, 401, 'unauthenticated');

        $guestList = $this->getJson('/api/local/waitress-calls');
        $this->assertErrorEnvelope($guestList, 401, 'unauthenticated');

        $inactive = $this->makeCashier(['is_active' => false]);
        $inactiveList = $this->withHeaders($this->apiHeaders($inactive))
            ->getJson('/api/local/waitress-calls');
        $this->assertErrorEnvelope($inactiveList, 403, 'account_disabled');

        $ownerList = $this->withHeaders($this->apiHeaders($owner))
            ->getJson('/api/local/waitress-calls');
        $ownerList->assertOk();
        $ownerList->assertJsonCount(1);
        $ownerList->assertJsonPath('0.id', $callId);
        $ownerList->assertJsonPath('0.room_name', 'Ruang Anggrek');
        $ownerList->assertJsonPath('0.session_id', $session->id);
        $ownerList->assertJsonPath('0.status', 'pending');
        $this->assertNotNull($ownerList->json('0.requested_at'));

        $cashierList = $this->withHeaders($this->apiHeaders($cashier))
            ->getJson('/api/local/waitress-calls');
        $cashierList->assertOk();
        $cashierList->assertJsonCount(1);

        $this->withHeaders($this->apiHeaders($cashier))
            ->postJson("/api/local/waitress-calls/{$callId}/resolve")
            ->assertOk();

        $pendingAfter = $this->withHeaders($this->apiHeaders($owner))
            ->getJson('/api/local/waitress-calls');
        $pendingAfter->assertOk();
        $pendingAfter->assertJsonCount(0);

        $resolvedList = $this->withHeaders($this->apiHeaders($owner))
            ->getJson('/api/local/waitress-calls?status=resolved');
        $resolvedList->assertOk();
        $resolvedList->assertJsonCount(1);
        $resolvedList->assertJsonPath('0.id', $callId);
        $resolvedList->assertJsonPath('0.status', 'resolved');

        $allList = $this->withHeaders($this->apiHeaders($owner))
            ->getJson('/api/local/waitress-calls?status=all');
        $allList->assertOk();
        $allList->assertJsonCount(1);

        $invalidStatus = $this->withHeaders($this->apiHeaders($owner))
            ->getJson('/api/local/waitress-calls?status=bogus');
        $this->assertErrorEnvelope($invalidStatus, 422, 'validation_error');
    }

    public function test_portal_resolve_is_deterministic_audited_and_broadcast(): void
    {
        $this->installLicense();
        $owner = $this->makeOwner();
        $cashier = $this->makeCashier(['name' => 'Kasir Satu']);
        $room = $this->makeRoom(['name' => 'Ruang Mawar']);
        $session = $this->makeActiveSession($room);
        $tabletToken = $this->makeDeviceToken($room, Device::TYPE_TABLET);

        $created = $this->withHeaders($this->deviceHeaders($tabletToken))
            ->postJson('/api/local/room/waitress-calls');
        $created->assertCreated();
        $callId = $created->json('id');

        Event::fake([WaitressCallChanged::class]);

        $resolve = $this->withHeaders($this->apiHeaders($cashier))
            ->postJson("/api/local/waitress-calls/{$callId}/resolve");
        $resolve->assertOk();
        $resolve->assertJsonPath('id', $callId);
        $resolve->assertJsonPath('status', 'resolved');
        $resolve->assertJsonPath('resolution', 'resolved_by_staff');
        $resolve->assertJsonPath('resolved_by_user_id', $cashier->id);
        $resolve->assertJsonPath('resolved_by_name', 'Kasir Satu');
        $this->assertNotNull($resolve->json('resolved_at'));

        $stored = WaitressCall::query()->findOrFail($callId);
        $resolvedAt = $stored->resolved_at->toIso8601String();
        $this->assertSame(WaitressCall::STATUS_RESOLVED, $stored->status);
        $this->assertSame(WaitressCall::RESOLUTION_RESOLVED_BY_STAFF, $stored->resolution);
        $this->assertSame($cashier->id, $stored->resolved_by_user_id);

        $audit = LocalAuditLog::query()->where('action', 'waitress.resolved')->sole();
        $this->assertSame($cashier->id, $audit->user_id);
        $this->assertSame('Kasir Satu', $audit->actor_name);
        $this->assertSame($callId, $audit->details_json['waitress_call_id']);
        $this->assertSame($room->id, $audit->details_json['room_id']);
        $this->assertSame($session->id, $audit->details_json['session_id']);
        $this->assertSame(WaitressCall::RESOLUTION_RESOLVED_BY_STAFF, $audit->details_json['resolution']);

        Event::assertDispatched(WaitressCallChanged::class, function (WaitressCallChanged $event) use ($callId) {
            return $event->action === 'resolved'
                && $event->call['id'] === $callId
                && $event->call['status'] === 'resolved'
                && $event->call['resolution'] === 'resolved_by_staff'
                && $event->broadcastWith()['action'] === 'resolved';
        });

        $repeat = $this->withHeaders($this->apiHeaders($owner))
            ->postJson("/api/local/waitress-calls/{$callId}/resolve");
        $this->assertErrorEnvelope($repeat, 409, 'operation_rejected');

        $afterRepeat = $stored->fresh();
        $this->assertSame($cashier->id, $afterRepeat->resolved_by_user_id);
        $this->assertSame($resolvedAt, $afterRepeat->resolved_at->toIso8601String());

        $deviceResolve = $this->withHeaders($this->deviceHeaders($tabletToken))
            ->postJson("/api/local/waitress-calls/{$callId}/resolve");
        $this->assertErrorEnvelope($deviceResolve, 401, 'unauthenticated');

        $missing = $this->withHeaders($this->apiHeaders($owner))
            ->postJson('/api/local/waitress-calls/00000000-0000-0000-0000-000000000000/resolve');
        $this->assertErrorEnvelope($missing, 404, 'not_found');

        $malformed = $this->withHeaders($this->apiHeaders($owner))
            ->postJson('/api/local/waitress-calls/not-a-uuid/resolve');
        $this->assertErrorEnvelope($malformed, 404, 'not_found');
    }

    public function test_manual_session_end_auto_resolves_pending_call_with_audit_and_broadcast(): void
    {
        $this->installLicense();
        $owner = $this->makeOwner();
        $room = $this->makeRoom(['name' => 'Ruang Kenanga']);
        $session = $this->makeActiveSession($room);
        $tabletToken = $this->makeDeviceToken($room, Device::TYPE_TABLET);

        $created = $this->withHeaders($this->deviceHeaders($tabletToken))
            ->postJson('/api/local/room/waitress-calls');
        $created->assertCreated();
        $callId = $created->json('id');

        Event::fake([WaitressCallChanged::class, RoomStateChanged::class, SiteMonitoringChanged::class]);

        $this->withHeaders($this->apiHeaders($owner))
            ->postJson("/api/local/sessions/{$session->id}/end", ['payment_method' => 'transfer'])
            ->assertOk();

        $call = WaitressCall::query()->findOrFail($callId);
        $this->assertSame(WaitressCall::STATUS_RESOLVED, $call->status);
        $this->assertSame(WaitressCall::RESOLUTION_SESSION_ENDED, $call->resolution);
        $this->assertNull($call->resolved_by_user_id);
        $this->assertNotNull($call->resolved_at);

        $audit = LocalAuditLog::query()->where('action', 'waitress.resolved')->sole();
        $this->assertNull($audit->user_id);
        $this->assertSame('system', $audit->actor_name);
        $this->assertSame($callId, $audit->details_json['waitress_call_id']);
        $this->assertSame(WaitressCall::RESOLUTION_SESSION_ENDED, $audit->details_json['resolution']);

        Event::assertDispatched(WaitressCallChanged::class, function (WaitressCallChanged $event) use ($callId) {
            return $event->action === 'resolved'
                && $event->call['id'] === $callId
                && $event->call['status'] === 'resolved'
                && $event->call['resolution'] === 'session_ended'
                && $event->call['resolved_by_user_id'] === null;
        });
    }

    public function test_overdue_expiry_via_device_request_and_scheduler_auto_resolves_calls(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();

        $roomA = $this->makeRoom(['name' => 'Ruang A']);
        $sessionA = $this->makeActiveSession($roomA, null, 60);
        $tokenA = $this->makeDeviceToken($roomA, Device::TYPE_TABLET);

        $roomB = $this->makeRoom(['name' => 'Ruang B']);
        $sessionB = $this->makeActiveSession($roomB, null, 60);
        $tokenB = $this->makeDeviceToken($roomB, Device::TYPE_TABLET);

        $callA = $this->withHeaders($this->deviceHeaders($tokenA))
            ->postJson('/api/local/room/waitress-calls')
            ->assertCreated()
            ->json('id');
        $callB = $this->withHeaders($this->deviceHeaders($tokenB))
            ->postJson('/api/local/room/waitress-calls')
            ->assertCreated()
            ->json('id');

        Event::fake([WaitressCallChanged::class]);

        $this->travelTo($base->copy()->addMinutes(61));

        $this->withHeaders($this->deviceHeaders($tokenA))
            ->getJson('/api/local/room/state')
            ->assertOk()
            ->assertJsonPath('session', null);

        $freshA = WaitressCall::query()->findOrFail($callA);
        $this->assertSame(WaitressCall::STATUS_RESOLVED, $freshA->status);
        $this->assertSame(WaitressCall::RESOLUTION_SESSION_ENDED, $freshA->resolution);
        $this->assertNull($freshA->resolved_by_user_id);
        $this->assertTrue($freshA->resolved_at->equalTo(KaraokeSession::query()->findOrFail($sessionA->id)->scheduled_end_at));
        $this->assertSame(WaitressCall::STATUS_PENDING, WaitressCall::query()->findOrFail($callB)->status);

        $this->artisan('sessions:expire')->assertExitCode(0);

        $freshB = WaitressCall::query()->findOrFail($callB);
        $this->assertSame(WaitressCall::STATUS_RESOLVED, $freshB->status);
        $this->assertSame(WaitressCall::RESOLUTION_SESSION_ENDED, $freshB->resolution);
        $this->assertNull($freshB->resolved_by_user_id);
        $this->assertTrue($freshB->resolved_at->equalTo(KaraokeSession::query()->findOrFail($sessionB->id)->scheduled_end_at));

        $this->assertSame(2, LocalAuditLog::query()->where('action', 'waitress.resolved')->count());
        Event::assertDispatched(WaitressCallChanged::class, fn (WaitressCallChanged $event) => $event->action === 'resolved' && $event->call['id'] === $callA);
        Event::assertDispatched(WaitressCallChanged::class, fn (WaitressCallChanged $event) => $event->action === 'resolved' && $event->call['id'] === $callB);
        Event::assertDispatchedTimes(WaitressCallChanged::class, 2);
    }

    public function test_waitress_channel_auth_and_event_contract(): void
    {
        $this->useReverb();
        $owner = $this->makeOwner();
        $cashier = $this->makeCashier();
        $room = $this->makeRoom();
        $tabletToken = $this->makeDeviceToken($room, Device::TYPE_TABLET);
        $clientToken = $this->makeDeviceToken($room, Device::TYPE_ROOM_CLIENT);

        $ownerAuth = $this->broadcastAuth([
            'socket_id' => '1234.5678',
            'channel_name' => 'private-site.waitress',
        ], $this->apiHeaders($owner));
        $ownerAuth->assertOk();
        $this->assertStringStartsWith('test-key:', $ownerAuth->json('auth'));

        $cashierAuth = $this->broadcastAuth([
            'socket_id' => '1234.5678',
            'channel_name' => 'private-site.waitress',
        ], $this->apiHeaders($cashier));
        $cashierAuth->assertOk();

        $tabletAuth = $this->broadcastAuth([
            'socket_id' => '1234.5678',
            'channel_name' => 'private-site.waitress',
        ], $this->deviceHeaders($tabletToken));
        $this->assertErrorEnvelope($tabletAuth, 403, 'forbidden');

        $clientAuth = $this->broadcastAuth([
            'socket_id' => '1234.5678',
            'channel_name' => 'private-site.waitress',
        ], $this->deviceHeaders($clientToken));
        $this->assertErrorEnvelope($clientAuth, 403, 'forbidden');

        $inactive = $this->makeCashier(['is_active' => false]);
        $inactiveAuth = $this->broadcastAuth([
            'socket_id' => '1234.5678',
            'channel_name' => 'private-site.waitress',
        ], $this->apiHeaders($inactive));
        $this->assertErrorEnvelope($inactiveAuth, 403, 'account_disabled');

        $guestAuth = $this->broadcastAuth([
            'socket_id' => '1234.5678',
            'channel_name' => 'private-site.waitress',
        ]);
        $this->assertErrorEnvelope($guestAuth, 401, 'unauthenticated');

        $event = new WaitressCallChanged('called', ['id' => 'call-1', 'status' => 'pending'], 'room-1', 'Ruang Satu');
        $this->assertInstanceOf(ShouldBroadcast::class, $event);
        $channels = $event->broadcastOn();
        $this->assertCount(1, $channels);
        $this->assertSame('private-site.waitress', $channels[0]->name);
        $this->assertSame('waitress.call', $event->broadcastAs());
        $payload = $event->broadcastWith();
        $this->assertSame(['action', 'call', 'room', 'server_time'], array_keys($payload));
        $this->assertSame('called', $payload['action']);
        $this->assertSame(['id' => 'call-1', 'status' => 'pending'], $payload['call']);
        $this->assertSame(['id' => 'room-1', 'name' => 'Ruang Satu'], $payload['room']);
        $this->assertStringEndsWith('+07:00', $payload['server_time']);
    }

    public function test_broadcast_failure_logs_warning_and_still_creates_call(): void
    {
        $this->installLicense();
        $room = $this->makeRoom();
        $this->makeActiveSession($room);
        $token = $this->makeDeviceToken($room, Device::TYPE_TABLET);

        config([
            'broadcasting.default' => 'throwing',
            'broadcasting.connections.throwing' => ['driver' => 'throwing'],
        ]);
        Broadcast::extend('throwing', fn () => new class implements Broadcaster
        {
            public function auth($request)
            {
                return true;
            }

            public function validAuthenticationResponse($request, $result)
            {
                return $result;
            }

            public function broadcast(array $channels, $event, array $payload = [])
            {
                throw new \RuntimeException('reverb down');
            }
        });

        Log::spy();

        $response = $this->withHeaders($this->deviceHeaders($token))
            ->postJson('/api/local/room/waitress-calls');
        $response->assertCreated();
        $this->assertSame(1, WaitressCall::query()->count());

        Log::shouldHaveReceived('warning')
            ->with('waitress.call broadcast failed', Mockery::on(fn ($context) => ($context['action'] ?? null) === 'called'))
            ->once();
    }
}
