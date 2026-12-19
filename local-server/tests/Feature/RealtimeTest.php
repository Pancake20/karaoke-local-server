<?php

namespace Tests\Feature;

use App\Events\RoomStateChanged;
use App\Events\SessionWarning;
use App\Events\SiteMonitoringChanged;
use App\Models\Device;
use App\Models\PlaybackState;
use Illuminate\Contracts\Broadcasting\Broadcaster;
use Illuminate\Contracts\Broadcasting\ShouldBroadcastNow;
use Illuminate\Support\Facades\Broadcast;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Log;
use Tests\TestCase;

class RealtimeTest extends TestCase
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

    public function test_broadcast_auth_authorizes_portal_users_and_own_room_devices(): void
    {
        $this->useReverb();
        $owner = $this->makeOwner();
        $cashier = $this->makeCashier();
        $room = $this->makeRoom();
        $deviceToken = $this->makeDeviceToken($room, Device::TYPE_ROOM_CLIENT);
        $tabletToken = $this->makeDeviceToken($room, Device::TYPE_TABLET);

        $ownerAuth = $this->broadcastAuth([
            'socket_id' => '1234.5678',
            'channel_name' => 'private-room.'.$room->id,
        ], $this->apiHeaders($owner));
        $ownerAuth->assertOk();
        $ownerAuth->assertJsonStructure(['auth']);
        $this->assertStringStartsWith('test-key:', $ownerAuth->json('auth'));

        $cashierAuth = $this->broadcastAuth([
            'socket_id' => '1234.5678',
            'channel_name' => 'private-room.'.$room->id,
        ], $this->apiHeaders($cashier));
        $cashierAuth->assertOk();
        $this->assertStringStartsWith('test-key:', $cashierAuth->json('auth'));

        $ownerMonitoring = $this->broadcastAuth([
            'socket_id' => '1234.5678',
            'channel_name' => 'private-site.monitoring',
        ], $this->apiHeaders($owner));
        $ownerMonitoring->assertOk();
        $this->assertStringStartsWith('test-key:', $ownerMonitoring->json('auth'));

        $deviceAuth = $this->broadcastAuth([
            'socket_id' => '1234.5678',
            'channel_name' => 'private-room.'.$room->id,
        ], $this->deviceHeaders($deviceToken));
        $deviceAuth->assertOk();
        $this->assertStringStartsWith('test-key:', $deviceAuth->json('auth'));

        $tabletAuth = $this->broadcastAuth([
            'socket_id' => '1234.5678',
            'channel_name' => 'private-room.'.$room->id,
        ], $this->deviceHeaders($tabletToken));
        $tabletAuth->assertOk();
    }

    public function test_broadcast_auth_rejects_wrong_room_monitoring_guests_and_inactive_users(): void
    {
        $this->useReverb();
        $owner = $this->makeOwner();
        $room = $this->makeRoom();
        $otherRoom = $this->makeRoom();
        $deviceToken = $this->makeDeviceToken($room, Device::TYPE_ROOM_CLIENT);

        $otherRoomAuth = $this->broadcastAuth([
            'socket_id' => '1234.5678',
            'channel_name' => 'private-room.'.$otherRoom->id,
        ], $this->deviceHeaders($deviceToken));
        $this->assertErrorEnvelope($otherRoomAuth, 403, 'forbidden');

        $deviceMonitoring = $this->broadcastAuth([
            'socket_id' => '1234.5678',
            'channel_name' => 'private-site.monitoring',
        ], $this->deviceHeaders($deviceToken));
        $this->assertErrorEnvelope($deviceMonitoring, 403, 'forbidden');

        $guest = $this->broadcastAuth([
            'socket_id' => '1234.5678',
            'channel_name' => 'private-room.'.$room->id,
        ]);
        $this->assertErrorEnvelope($guest, 401, 'unauthenticated');

        $invalid = $this->broadcastAuth([
            'socket_id' => '1234.5678',
            'channel_name' => 'private-room.'.$room->id,
        ], [
            'Authorization' => 'Bearer invalid-token',
            'Accept' => 'application/json',
        ]);
        $this->assertErrorEnvelope($invalid, 401, 'unauthenticated');

        $inactive = $this->makeCashier(['is_active' => false]);
        $inactiveAuth = $this->broadcastAuth([
            'socket_id' => '1234.5678',
            'channel_name' => 'private-room.'.$room->id,
        ], $this->apiHeaders($inactive));
        $this->assertErrorEnvelope($inactiveAuth, 403, 'account_disabled');
    }

    public function test_event_classes_define_contract_channels_and_payloads(): void
    {
        $roomState = new RoomStateChanged('room-1', 'session.started', [
            'room_id' => 'room-1',
            'reason' => 'session.started',
        ]);
        $this->assertInstanceOf(ShouldBroadcastNow::class, $roomState);
        $roomStateChannels = $roomState->broadcastOn();
        $this->assertCount(1, $roomStateChannels);
        $this->assertSame('private-room.room-1', $roomStateChannels[0]->name);
        $this->assertSame('room.state', $roomState->broadcastAs());
        $this->assertSame(
            ['room_id' => 'room-1', 'reason' => 'session.started'],
            $roomState->broadcastWith(),
        );

        $warning = new SessionWarning('room-1', 'session-1', 300, 'Sesi akan berakhir dalam 5 menit.');
        $warningChannels = $warning->broadcastOn();
        $this->assertSame('private-room.room-1', $warningChannels[0]->name);
        $this->assertSame('session.warning', $warning->broadcastAs());
        $payload = $warning->broadcastWith();
        $this->assertSame(
            ['room_id', 'session_id', 'remaining_seconds', 'message', 'server_time'],
            array_keys($payload),
        );
        $this->assertSame('room-1', $payload['room_id']);
        $this->assertSame('session-1', $payload['session_id']);
        $this->assertSame(300, $payload['remaining_seconds']);
        $this->assertSame('Sesi akan berakhir dalam 5 menit.', $payload['message']);
        $this->assertStringEndsWith('+07:00', $payload['server_time']);

        $monitoring = new SiteMonitoringChanged('room-1', 'occupied', 2, ['status' => 'active'], 'session.started');
        $monitoringChannels = $monitoring->broadcastOn();
        $this->assertSame('private-site.monitoring', $monitoringChannels[0]->name);
        $this->assertSame('site.monitoring', $monitoring->broadcastAs());
        $monitoringPayload = $monitoring->broadcastWith();
        $this->assertSame(
            ['room_id', 'room_status', 'active_sessions', 'license', 'reason', 'server_time'],
            array_keys($monitoringPayload),
        );
        $this->assertSame('room-1', $monitoringPayload['room_id']);
        $this->assertSame('occupied', $monitoringPayload['room_status']);
        $this->assertSame(2, $monitoringPayload['active_sessions']);
        $this->assertSame(['status' => 'active'], $monitoringPayload['license']);
        $this->assertSame('session.started', $monitoringPayload['reason']);
        $this->assertStringEndsWith('+07:00', $monitoringPayload['server_time']);
    }

    public function test_room_and_session_actions_dispatch_realtime_events_with_reasons(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();
        $owner = $this->makeOwner();
        $cashier = $this->makeCashier();
        $type = $this->makeRoomType(['name' => 'Realtime', 'hourly_rate' => 75000]);
        $ownerHeaders = $this->apiHeaders($owner);
        $cashierHeaders = $this->apiHeaders($cashier);

        Event::fake([RoomStateChanged::class, SiteMonitoringChanged::class]);

        $created = $this->withHeaders($ownerHeaders)->postJson('/api/local/rooms', [
            'name' => 'Ruang Event',
            'room_type_id' => $type->id,
        ]);
        $created->assertCreated();
        $roomId = $created->json('id');

        Event::assertDispatched(RoomStateChanged::class, function (RoomStateChanged $event) use ($roomId) {
            return $event->roomId === $roomId
                && $event->reason === 'room.created'
                && $event->payload['room_id'] === $roomId
                && ($event->payload['room']['id'] ?? null) === $roomId
                && isset($event->payload['license'], $event->payload['branding'], $event->payload['playback']);
        });
        Event::assertDispatched(SiteMonitoringChanged::class, function (SiteMonitoringChanged $event) use ($roomId) {
            return $event->roomId === $roomId
                && $event->reason === 'room.created'
                && $event->roomStatus === 'available'
                && $event->activeSessions === 0
                && ($event->license['status'] ?? null) === 'active';
        });

        $start = $this->withHeaders($cashierHeaders)->postJson('/api/local/sessions/start', [
            'room_id' => $roomId,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $start->assertCreated();
        $sessionId = $start->json('session.id');

        Event::assertDispatched(RoomStateChanged::class, function (RoomStateChanged $event) use ($roomId, $sessionId) {
            return $event->roomId === $roomId
                && $event->reason === 'session.started'
                && ($event->payload['session']['id'] ?? null) === $sessionId
                && ($event->payload['room']['id'] ?? null) === $roomId;
        });
        Event::assertDispatched(SiteMonitoringChanged::class, function (SiteMonitoringChanged $event) use ($roomId, $sessionId) {
            return $event->roomId === $roomId
                && $event->reason === 'session.started'
                && $event->roomStatus === 'occupied'
                && $event->activeSessions === 1;
        });

        $this->withHeaders($cashierHeaders)
            ->postJson("/api/local/rooms/{$roomId}/toggle-lock")
            ->assertOk();
        Event::assertDispatched(RoomStateChanged::class, function (RoomStateChanged $event) use ($roomId) {
            return $event->roomId === $roomId
                && $event->reason === 'tablet.locked'
                && $event->payload['tablet_locked'] === true;
        });

        $this->withHeaders($ownerHeaders)
            ->patchJson("/api/local/rooms/{$roomId}", ['name' => 'Ruang Event Baru'])
            ->assertOk();
        Event::assertDispatched(RoomStateChanged::class, function (RoomStateChanged $event) use ($roomId) {
            return $event->roomId === $roomId
                && $event->reason === 'room.updated'
                && $event->payload['room']['name'] === 'Ruang Event Baru';
        });
        Event::assertDispatched(SiteMonitoringChanged::class, function (SiteMonitoringChanged $event) use ($roomId) {
            return $event->roomId === $roomId && $event->reason === 'room.updated';
        });

        $this->withHeaders($cashierHeaders)->postJson("/api/local/sessions/{$sessionId}/end", [])
            ->assertOk();

        Event::assertDispatched(RoomStateChanged::class, function (RoomStateChanged $event) use ($roomId) {
            return $event->roomId === $roomId
                && $event->reason === 'session.ended'
                && $event->payload['session'] === null
                && $event->payload['room']['id'] === $roomId;
        });
        Event::assertDispatched(SiteMonitoringChanged::class, function (SiteMonitoringChanged $event) use ($roomId) {
            return $event->roomId === $roomId
                && $event->reason === 'session.ended'
                && $event->roomStatus === 'available'
                && $event->activeSessions === 0;
        });
    }

    public function test_session_warning_event_channel_and_payload_from_command(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();
        $room = $this->makeRoom(['name' => 'Ruang Warning']);
        $session = $this->makeActiveSession($room, null, 60);

        $this->travelTo($base->copy()->addMinutes(56));
        Event::fake([SessionWarning::class]);

        $this->artisan('sessions:warning')->assertExitCode(0);

        Event::assertDispatched(SessionWarning::class, function (SessionWarning $event) use ($room, $session) {
            $payload = $event->broadcastWith();

            return $event->roomId === $room->id
                && $event->sessionId === $session->id
                && $event->remainingSeconds === 240
                && $event->broadcastAs() === 'session.warning'
                && $event->broadcastOn()[0]->name === 'private-room.'.$room->id
                && $payload['room_id'] === $room->id
                && $payload['session_id'] === $session->id
                && $payload['remaining_seconds'] === 240
                && str_contains($payload['message'], 'menit');
        });
        Event::assertDispatchedTimes(SessionWarning::class, 1);
    }

    public function test_room_state_broadcast_failure_logs_warning_and_persists_playback_state(): void
    {
        $this->installLicense();
        $room = $this->makeRoom();
        $session = $this->makeActiveSession($room);
        $token = $this->makeDeviceToken($room, Device::TYPE_ROOM_CLIENT);
        $headers = $this->deviceHeaders($token);

        $this->withHeaders($headers)->postJson('/api/local/room/queue', [
            'youtube_url' => 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            'title' => 'Satu',
        ])->assertCreated();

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

        $play = $this->withHeaders($headers)->postJson('/api/local/room/playback', ['action' => 'play']);
        $play->assertOk();
        $play->assertJsonPath('status', 'playing');
        $play->assertJsonPath('position_seconds', 0);

        $state = PlaybackState::query()->where('room_id', $room->id)->firstOrFail();
        $this->assertSame(PlaybackState::STATUS_PLAYING, $state->status);
        $this->assertSame($session->id, $state->session_id);

        Log::shouldHaveReceived('warning')
            ->once()
            ->withArgs(fn (string $message, array $context): bool => $message === 'room.state broadcast failed'
                && $context['room_id'] === $room->id
                && $context['reason'] === 'playback.play'
                && $context['error'] === 'reverb down');
    }
}
