<?php

namespace Tests\Feature;

use App\Events\RoomStateChanged;
use App\Events\SiteMonitoringChanged;
use App\Models\Device;
use App\Models\KaraokeSession;
use App\Models\LocalAuditLog;
use App\Models\Room;
use App\Models\Transaction;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class SessionAutoExpireTest extends TestCase
{
    public function test_request_state_auto_ends_overdue_prepaid_session_and_locks_room(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();
        $owner = $this->makeOwner();
        $room = $this->makeRoom(['hourly_rate' => 150000]);
        $token = $this->makeDeviceToken($room, Device::TYPE_TABLET);

        $start = $this->withHeaders($this->apiHeaders($owner))->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $start->assertCreated();
        $sessionId = $start->json('session.id');

        $this->assertSame(1, Transaction::query()->count());

        Event::fake([RoomStateChanged::class, SiteMonitoringChanged::class]);

        $this->travelTo($base->copy()->addMinutes(61));

        $response = $this->withHeaders($this->deviceHeaders($token))->getJson('/api/local/room/state');
        $response->assertOk();
        $response->assertJsonPath('session', null);
        $response->assertJsonPath('remaining_seconds', 0);
        $response->assertJsonPath('queue', []);
        $response->assertJsonPath('playback.status', 'idle');
        $response->assertJsonPath('playback.current_item', null);

        $session = KaraokeSession::query()->findOrFail($sessionId);
        $this->assertSame(KaraokeSession::STATUS_ENDED, $session->status);
        $this->assertTrue($session->actual_end_at->equalTo($session->scheduled_end_at));
        $this->assertSame(150000, (int) $session->total_amount);
        $this->assertSame(Room::STATUS_AVAILABLE, $room->fresh()->status);
        $this->assertSame(1, Transaction::query()->count());

        $audit = LocalAuditLog::query()->where('action', 'session.auto_ended')->first();
        $this->assertNotNull($audit);
        $this->assertSame($sessionId, $audit->details_json['session_id']);
        $this->assertSame($room->id, $audit->details_json['room_id']);
        $this->assertTrue($audit->details_json['prepaid']);

        Event::assertDispatched(RoomStateChanged::class, function (RoomStateChanged $event) use ($room) {
            return $event->roomId === $room->id
                && $event->reason === 'session.auto_ended'
                && $event->payload['session'] === null;
        });
        Event::assertDispatched(SiteMonitoringChanged::class, function (SiteMonitoringChanged $event) use ($room) {
            return $event->roomId === $room->id && $event->reason === 'session.auto_ended';
        });
    }

    public function test_request_auto_ends_overdue_postpaid_session_at_scheduled_end_without_new_transaction(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();
        $room = $this->makeRoom(['hourly_rate' => 75000]);
        $session = $this->makeActiveSession($room, null, 60);
        $token = $this->makeDeviceToken($room, Device::TYPE_ROOM_CLIENT);
        $headers = $this->deviceHeaders($token);

        $this->withHeaders($headers)->postJson('/api/local/room/queue', [
            'youtube_url' => 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        ])->assertCreated();
        $this->withHeaders($headers)->postJson('/api/local/room/playback', ['action' => 'play'])
            ->assertOk()
            ->assertJsonPath('status', 'playing');

        $this->travelTo($base->copy()->addMinutes(90));

        $state = $this->withHeaders($headers)->getJson('/api/local/room/state');
        $state->assertOk();
        $state->assertJsonPath('session', null);
        $state->assertJsonPath('queue', []);
        $state->assertJsonPath('playback.status', 'idle');
        $state->assertJsonPath('playback.current_item', null);

        $fresh = $session->fresh();
        $this->assertSame(KaraokeSession::STATUS_ENDED, $fresh->status);
        $this->assertTrue($fresh->actual_end_at->equalTo($fresh->scheduled_end_at));
        $this->assertSame(75000, (int) $fresh->total_amount);
        $this->assertSame(0, Transaction::query()->where('session_id', $session->id)->count());
        $this->assertSame(Room::STATUS_AVAILABLE, $room->fresh()->status);

        $audit = LocalAuditLog::query()->where('action', 'session.auto_ended')->firstOrFail();
        $this->assertFalse($audit->details_json['prepaid']);
        $this->assertSame(75000, $audit->details_json['amount']);
    }

    public function test_overdue_room_rejects_search_and_playback_with_409_and_queue_with_422_and_ends_session(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();

        $cases = [
            ['getJson', '/api/local/room/youtube/search?q=lagu', [], 409],
            ['postJson', '/api/local/room/playback', ['action' => 'pause'], 409],
            ['postJson', '/api/local/room/playback', ['action' => 'next'], 409],
            ['postJson', '/api/local/room/playback', ['action' => 'skip'], 409],
            ['postJson', '/api/local/room/queue', ['youtube_url' => 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'], 422],
        ];

        foreach ($cases as [$method, $uri, $payload, $expectedStatus]) {
            $this->travelTo($base);
            $room = $this->makeRoom();
            $session = $this->makeActiveSession($room, null, 60);
            $token = $this->makeDeviceToken($room, Device::TYPE_TABLET);

            $this->travelTo($base->copy()->addMinutes(61));

            $response = $this->withHeaders($this->deviceHeaders($token))->{$method}($uri, $payload);
            $this->assertErrorEnvelope($response, $expectedStatus, 'operation_rejected');

            $fresh = $session->fresh();
            $this->assertSame(KaraokeSession::STATUS_ENDED, $fresh->status);
            $this->assertTrue($fresh->actual_end_at->equalTo($fresh->scheduled_end_at));
        }
    }

    public function test_active_session_before_scheduled_end_remains_active_and_controls_work(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();

        config([
            'youtube.search_enabled' => true,
            'youtube.search_provider' => 'sidecar',
            'youtube.search_url' => 'http://yt.test',
            'youtube.search_cache_seconds' => 60,
        ]);

        Http::fake([
            '*' => Http::response([
                'results' => [
                    [
                        'video_id' => 'dQw4w9WgXcQ',
                        'title' => 'Lagu Satu',
                        'channel_title' => 'Channel',
                    ],
                ],
            ], 200),
        ]);

        $room = $this->makeRoom();
        $session = $this->makeActiveSession($room, null, 60);
        $token = $this->makeDeviceToken($room, Device::TYPE_TABLET);
        $headers = $this->deviceHeaders($token);

        $state = $this->withHeaders($headers)->getJson('/api/local/room/state');
        $state->assertOk();
        $state->assertJsonPath('session.id', $session->id);
        $state->assertJsonPath('session.status', 'active');

        $search = $this->withHeaders($headers)->getJson('/api/local/room/youtube/search?q=lagu');
        $search->assertOk();
        $search->assertJsonPath('0.video_id', 'dQw4w9WgXcQ');

        $queue = $this->withHeaders($headers)->postJson('/api/local/room/queue', [
            'youtube_url' => 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        ]);
        $queue->assertCreated();

        $play = $this->withHeaders($headers)->postJson('/api/local/room/playback', ['action' => 'play']);
        $play->assertOk();
        $play->assertJsonPath('status', 'playing');
        $play->assertJsonPath('current_item.id', $queue->json('id'));

        $fresh = $session->fresh();
        $this->assertSame(KaraokeSession::STATUS_ACTIVE, $fresh->status);
        $this->assertNull($fresh->actual_end_at);
        $this->assertSame(0, LocalAuditLog::query()->where('action', 'session.auto_ended')->count());
    }

    public function test_per_room_request_expires_only_that_room_and_scheduler_remains_backstop(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();

        $roomA = $this->makeRoom();
        $sessionA = $this->makeActiveSession($roomA, null, 60);
        $tokenA = $this->makeDeviceToken($roomA, Device::TYPE_TABLET);

        $roomB = $this->makeRoom();
        $sessionB = $this->makeActiveSession($roomB, null, 60);
        $tokenB = $this->makeDeviceToken($roomB, Device::TYPE_TABLET);

        $this->travelTo($base->copy()->addMinutes(61));

        $stateA = $this->withHeaders($this->deviceHeaders($tokenA))->getJson('/api/local/room/state');
        $stateA->assertOk();
        $stateA->assertJsonPath('session', null);

        $this->assertSame(KaraokeSession::STATUS_ENDED, $sessionA->fresh()->status);
        $this->assertSame(KaraokeSession::STATUS_ACTIVE, $sessionB->fresh()->status);

        $this->artisan('sessions:expire')->assertExitCode(0);

        $freshB = $sessionB->fresh();
        $this->assertSame(KaraokeSession::STATUS_ENDED, $freshB->status);
        $this->assertTrue($freshB->actual_end_at->equalTo($freshB->scheduled_end_at));

        $stateB = $this->withHeaders($this->deviceHeaders($tokenB))->getJson('/api/local/room/state');
        $stateB->assertOk();
        $stateB->assertJsonPath('session', null);
    }

    public function test_room_without_session_state_returns_200_with_null_session(): void
    {
        $this->installLicense();
        $room = $this->makeRoom(['is_tablet_locked' => true]);
        $token = $this->makeDeviceToken($room, Device::TYPE_TABLET);

        $response = $this->withHeaders($this->deviceHeaders($token))->getJson('/api/local/room/state');
        $response->assertOk();
        $response->assertJsonPath('session', null);
        $response->assertJsonPath('remaining_seconds', 0);
        $response->assertJsonPath('tablet_locked', true);
        $response->assertJsonPath('playback.status', 'idle');
        $this->assertSame(0, LocalAuditLog::query()->where('action', 'session.auto_ended')->count());
    }
}
