<?php

namespace Tests\Feature;

use App\Events\RoomStateChanged;
use App\Models\Device;
use App\Models\MediaCacheEntry;
use App\Models\PlaybackState;
use App\Models\QueueItem;
use App\Services\PlaybackService;
use App\Services\Presented;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\TestCase;

class RoomClientTest extends TestCase
{
    private function postQueue(string $token, string $url, ?string $title = null)
    {
        $payload = ['youtube_url' => $url];

        if ($title !== null) {
            $payload['title'] = $title;
        }

        return $this->withHeaders($this->deviceHeaders($token))->postJson('/api/local/room/queue', $payload);
    }

    public function test_realtime_config_requires_device_token_and_returns_reverb_key(): void
    {
        $guest = $this->getJson('/api/local/realtime/config');
        $this->assertErrorEnvelope($guest, 401, 'unauthenticated');

        config(['broadcasting.connections.reverb.key' => 'test-reverb-key']);
        $room = $this->makeRoom();
        $token = $this->makeDeviceToken($room, Device::TYPE_ROOM_CLIENT);

        $response = $this->withHeaders($this->deviceHeaders($token))->getJson('/api/local/realtime/config');
        $response->assertOk()->assertExactJson(['key' => 'test-reverb-key']);

        config(['broadcasting.connections.reverb.key' => '']);
        $unavailable = $this->withHeaders($this->deviceHeaders($token))->getJson('/api/local/realtime/config');
        $this->assertErrorEnvelope($unavailable, 503, 'realtime_unavailable');
    }

    public function test_room_state_requires_device_token_and_returns_contract_shape(): void
    {
        $guest = $this->getJson('/api/local/room/state');
        $this->assertErrorEnvelope($guest, 401, 'unauthenticated');

        $badToken = $this->withHeaders($this->deviceHeaders('dev_invalid'))->getJson('/api/local/room/state');
        $this->assertErrorEnvelope($badToken, 401, 'unauthenticated');

        $this->installLicense();
        $this->setBranding(['site_name' => 'Karaoke Harmoni']);
        $room = $this->makeRoom(['name' => 'Ruang Satu', 'hourly_rate' => 75000]);
        $token = $this->makeDeviceToken($room, Device::TYPE_ROOM_CLIENT);

        $response = $this->withHeaders($this->deviceHeaders($token))->getJson('/api/local/room/state');
        $response->assertOk();
        $response->assertJsonMissingPath('data');
        $response->assertJsonStructure([
            'room' => ['id', 'name', 'room_type_name', 'hourly_rate'],
            'session',
            'remaining_seconds',
            'queue',
            'playback' => ['status', 'current_item', 'position_seconds', 'volume', 'updated_at', 'confirmed_at'],
            'tablet_locked',
            'license' => ['site_code', 'site_name', 'status', 'max_rooms', 'issued_at', 'expires_at', 'offline_grace_days', 'offline_days_count', 'last_verified_online_at', 'can_start_session', 'can_extend_session'],
            'branding' => ['site_name', 'tagline', 'logo_url', 'logo_type', 'primary_color', 'secondary_color', 'receipt_footer', 'theme', 'updated_at'],
            'server_time',
        ]);
        $response->assertJsonPath('room.id', $room->id);
        $response->assertJsonPath('room.name', 'Ruang Satu');
        $response->assertJsonPath('room.hourly_rate', 75000);
        $response->assertJsonPath('session', null);
        $response->assertJsonPath('remaining_seconds', 0);
        $response->assertJsonPath('queue', []);
        $response->assertJsonPath('playback.status', 'idle');
        $response->assertJsonPath('playback.current_item', null);
        $response->assertJsonPath('playback.volume', 100);
        $response->assertJsonPath('playback.confirmed_at', null);
        $response->assertJsonPath('tablet_locked', false);
        $response->assertJsonPath('license.status', 'active');
        $response->assertJsonPath('branding.site_name', 'Karaoke Harmoni');
        $this->assertStringEndsWith('+07:00', $response->json('server_time'));
        $this->assertStringEndsWith('+07:00', $response->json('playback.updated_at'));

        $this->assertTrue(Device::query()->where('room_id', $room->id)->firstOrFail()->isOnline());
    }

    public function test_queue_add_validates_url_resolves_session_resequences_and_is_room_scoped(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);
        $this->installLicense();

        $roomA = $this->makeRoom(['name' => 'A']);
        $roomB = $this->makeRoom(['name' => 'B']);
        $sessionA = $this->makeActiveSession($roomA);
        $sessionB = $this->makeActiveSession($roomB);
        $tokenA = $this->makeDeviceToken($roomA, Device::TYPE_TABLET);
        $tokenB = $this->makeDeviceToken($roomB, Device::TYPE_TABLET);

        $first = $this->postQueue($tokenA, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'Lagu Satu');
        $first->assertCreated();
        $first->assertJsonMissingPath('data');
        $first->assertJsonStructure([
            'id', 'session_id', 'youtube_url', 'youtube_video_id', 'title',
            'thumbnail_url', 'position', 'status', 'added_at', 'added_by',
        ]);
        $first->assertJsonPath('session_id', $sessionA->id);
        $first->assertJsonPath('youtube_video_id', 'dQw4w9WgXcQ');
        $first->assertJsonPath('youtube_url', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
        $first->assertJsonPath('title', 'Lagu Satu');
        $first->assertJsonPath('thumbnail_url', 'https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
        $first->assertJsonPath('position', 1);
        $first->assertJsonPath('status', 'queued');
        $first->assertJsonPath('added_by', 'tablet');
        $this->assertStringEndsWith('+07:00', $first->json('added_at'));

        $second = $this->postQueue($tokenA, 'https://youtu.be/abcdefghijk');
        $second->assertCreated();
        $second->assertJsonPath('position', 2);
        $second->assertJsonPath('title', '');
        $second->assertJsonPath('youtube_video_id', 'abcdefghijk');

        $third = $this->postQueue($tokenA, 'https://www.youtube.com/shorts/zyxwvutsrqp');
        $third->assertCreated();
        $third->assertJsonPath('position', 3);

        $invalid = $this->postQueue($tokenA, 'https://vimeo.com/12345');
        $this->assertErrorEnvelope($invalid, 422, 'validation_error');
        $invalid->assertJsonStructure(['errors' => ['youtube_url']]);

        $roomC = $this->makeRoom(['name' => 'C']);
        $tokenC = $this->makeDeviceToken($roomC, Device::TYPE_ROOM_CLIENT);
        $noSession = $this->postQueue($tokenC, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
        $this->assertErrorEnvelope($noSession, 422, 'operation_rejected');

        $removed = $this->withHeaders($this->deviceHeaders($tokenA))
            ->deleteJson('/api/local/room/queue/'.$second->json('id'));
        $removed->assertOk();
        $removed->assertJsonPath('deleted', true);
        $removed->assertJsonPath('id', $second->json('id'));

        $state = $this->withHeaders($this->deviceHeaders($tokenA))->getJson('/api/local/room/state');
        $state->assertOk();
        $queue = $state->json('queue');
        $this->assertCount(2, $queue);
        $this->assertSame($first->json('id'), $queue[0]['id']);
        $this->assertSame(1, $queue[0]['position']);
        $this->assertSame($third->json('id'), $queue[1]['id']);
        $this->assertSame(2, $queue[1]['position']);

        $missing = $this->withHeaders($this->deviceHeaders($tokenA))
            ->deleteJson('/api/local/room/queue/'.Str::uuid());
        $this->assertErrorEnvelope($missing, 404, 'not_found');

        $foreignItem = QueueItem::create([
            'session_id' => $sessionB->id,
            'youtube_url' => 'https://www.youtube.com/watch?v=abcdefghijk',
            'youtube_video_id' => 'abcdefghijk',
            'title' => 'Lagu Room B',
            'thumbnail_url' => 'https://img.youtube.com/vi/abcdefghijk/hqdefault.jpg',
            'position' => 1,
            'status' => QueueItem::STATUS_QUEUED,
            'added_by' => 'tablet',
        ]);

        $foreignDelete = $this->withHeaders($this->deviceHeaders($tokenA))
            ->deleteJson('/api/local/room/queue/'.$foreignItem->id);
        $this->assertErrorEnvelope($foreignDelete, 404, 'not_found');
        $this->assertNotNull(QueueItem::query()->find($foreignItem->id));

        $stateB = $this->withHeaders($this->deviceHeaders($tokenB))->getJson('/api/local/room/state');
        $stateB->assertJsonPath('queue.0.id', $foreignItem->id);
        $stateB->assertJsonPath('queue.0.title', 'Lagu Room B');
    }

    public function test_playback_commands_volume_validation_and_state_reporting(): void
    {
        $this->installLicense();
        $room = $this->makeRoom();
        $session = $this->makeActiveSession($room);
        $token = $this->makeDeviceToken($room, Device::TYPE_ROOM_CLIENT);

        $item1 = $this->postQueue($token, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'Satu')->json();
        $item2 = $this->postQueue($token, 'https://www.youtube.com/watch?v=abcdefghijk', 'Dua')->json();
        $item3 = $this->postQueue($token, 'https://www.youtube.com/watch?v=zyxwvutsrqp', 'Tiga')->json();

        $headers = $this->deviceHeaders($token);

        $play = $this->withHeaders($headers)->postJson('/api/local/room/playback', ['action' => 'play']);
        $play->assertOk();
        $play->assertJsonMissingPath('data');
        $play->assertJsonPath('status', 'playing');
        $play->assertJsonPath('current_item.id', $item1['id']);
        $play->assertJsonPath('position_seconds', 0);
        $play->assertJsonPath('volume', 100);
        $play->assertJsonPath('confirmed_at', null);
        $this->assertStringEndsWith('+07:00', $play->json('updated_at'));

        $pause = $this->withHeaders($headers)->postJson('/api/local/room/playback', ['action' => 'pause']);
        $pause->assertOk();
        $pause->assertJsonPath('status', 'paused');
        $pause->assertJsonPath('current_item.id', $item1['id']);

        $badVolume = $this->withHeaders($headers)->postJson('/api/local/room/playback', [
            'action' => 'volume',
            'volume' => 150,
        ]);
        $this->assertErrorEnvelope($badVolume, 422, 'validation_error');
        $badVolume->assertJsonStructure(['errors' => ['volume']]);

        $volume = $this->withHeaders($headers)->postJson('/api/local/room/playback', [
            'action' => 'volume',
            'volume' => 85,
        ]);
        $volume->assertOk();
        $volume->assertJsonPath('volume', 85);
        $volume->assertJsonPath('status', 'paused');

        $skip = $this->withHeaders($headers)->postJson('/api/local/room/playback', ['action' => 'skip']);
        $skip->assertOk();
        $skip->assertJsonPath('status', 'playing');
        $skip->assertJsonPath('current_item.id', $item2['id']);
        $this->assertSame(
            QueueItem::STATUS_SKIPPED,
            QueueItem::query()->findOrFail($item1['id'])->status
        );

        $report = $this->withHeaders($headers)->postJson('/api/local/room/playback/state', [
            'status' => 'paused',
            'position_seconds' => 42,
            'video_id' => 'abcdefghijk',
        ]);
        $report->assertOk();
        $report->assertJsonPath('status', 'playing');
        $report->assertJsonPath('position_seconds', 42);
        $report->assertJsonPath('current_item.id', $item2['id']);

        $this->travel(15)->seconds();

        $pausedReport = $this->withHeaders($headers)->postJson('/api/local/room/playback/state', [
            'status' => 'paused',
            'position_seconds' => 42,
            'video_id' => 'abcdefghijk',
        ]);
        $pausedReport->assertOk();
        $pausedReport->assertJsonPath('status', 'paused');
        $pausedReport->assertJsonPath('position_seconds', 42);
        $pausedReport->assertJsonPath('current_item.id', $item2['id']);

        $playSpecific = $this->withHeaders($headers)->postJson('/api/local/room/playback', [
            'action' => 'play',
            'video_id' => 'zyxwvutsrqp',
        ]);
        $playSpecific->assertOk();
        $playSpecific->assertJsonPath('status', 'playing');
        $playSpecific->assertJsonPath('current_item.id', $item3['id']);
        $this->assertSame(
            QueueItem::STATUS_SKIPPED,
            QueueItem::query()->findOrFail($item2['id'])->status
        );

        $resume = $this->withHeaders($headers)->postJson('/api/local/room/playback', [
            'action' => 'play',
            'position_seconds' => 10,
        ]);
        $resume->assertOk();
        $resume->assertJsonPath('status', 'playing');
        $resume->assertJsonPath('position_seconds', 10);
        $resume->assertJsonPath('current_item.id', $item3['id']);

        $invalidAction = $this->withHeaders($headers)->postJson('/api/local/room/playback', ['action' => 'stop']);
        $this->assertErrorEnvelope($invalidAction, 422, 'validation_error');
        $invalidAction->assertJsonStructure(['errors' => ['action']]);

        $removeCurrent = $this->withHeaders($headers)
            ->deleteJson('/api/local/room/queue/'.$item3['id']);
        $removeCurrent->assertOk();

        $state = PlaybackState::query()->where('room_id', $room->id)->firstOrFail();
        $this->assertSame(PlaybackState::STATUS_IDLE, $state->status);
        $this->assertNull($state->current_item_id);
        $this->assertSame($session->id, $state->session_id);
    }

    public function test_command_hold_guards_conflicting_reports_but_always_updates_position(): void
    {
        $this->installLicense();
        $room = $this->makeRoom();
        $session = $this->makeActiveSession($room);
        $token = $this->makeDeviceToken($room, Device::TYPE_ROOM_CLIENT);
        $headers = $this->deviceHeaders($token);

        $item1 = $this->postQueue($token, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'Satu')->json();
        $item2 = $this->postQueue($token, 'https://www.youtube.com/watch?v=abcdefghijk', 'Dua')->json();

        $this->withHeaders($headers)->postJson('/api/local/room/playback', ['action' => 'play'])
            ->assertOk()
            ->assertJsonPath('status', 'playing')
            ->assertJsonPath('current_item.id', $item1['id']);

        $conflictPaused = $this->withHeaders($headers)->postJson('/api/local/room/playback/state', [
            'status' => 'paused',
            'position_seconds' => 12,
        ]);
        $conflictPaused->assertOk();
        $conflictPaused->assertJsonPath('status', 'playing');
        $conflictPaused->assertJsonPath('position_seconds', 12);
        $conflictPaused->assertJsonPath('confirmed_at', null);

        $samePlaying = $this->withHeaders($headers)->postJson('/api/local/room/playback/state', [
            'status' => 'playing',
            'position_seconds' => 15,
        ]);
        $samePlaying->assertOk();
        $samePlaying->assertJsonPath('status', 'playing');
        $samePlaying->assertJsonPath('position_seconds', 15);
        $this->assertNotNull($samePlaying->json('confirmed_at'));

        $ended = $this->withHeaders($headers)->postJson('/api/local/room/playback/state', [
            'status' => 'ended',
            'position_seconds' => 180,
        ]);
        $ended->assertOk();
        $ended->assertJsonPath('status', 'ended');
        $ended->assertJsonPath('position_seconds', 180);

        $this->withHeaders($headers)->postJson('/api/local/room/playback', ['action' => 'pause'])
            ->assertOk()
            ->assertJsonPath('status', 'paused');

        $conflictPlaying = $this->withHeaders($headers)->postJson('/api/local/room/playback/state', [
            'status' => 'playing',
            'position_seconds' => 20,
        ]);
        $conflictPlaying->assertOk();
        $conflictPlaying->assertJsonPath('status', 'paused');
        $conflictPlaying->assertJsonPath('position_seconds', 20);

        $this->travel(14)->seconds();
        $stillHeld = $this->withHeaders($headers)->postJson('/api/local/room/playback/state', [
            'status' => 'playing',
            'position_seconds' => 21,
        ]);
        $stillHeld->assertOk();
        $stillHeld->assertJsonPath('status', 'paused');
        $stillHeld->assertJsonPath('position_seconds', 21);

        $this->travel(1)->seconds();
        $afterHold = $this->withHeaders($headers)->postJson('/api/local/room/playback/state', [
            'status' => 'playing',
            'position_seconds' => 22,
        ]);
        $afterHold->assertOk();
        $afterHold->assertJsonPath('status', 'playing');
        $afterHold->assertJsonPath('position_seconds', 22);

        $this->withHeaders($headers)->postJson('/api/local/room/playback', ['action' => 'skip'])
            ->assertOk()
            ->assertJsonPath('status', 'playing')
            ->assertJsonPath('current_item.id', $item2['id'])
            ->assertJsonPath('confirmed_at', null);

        $skipConflict = $this->withHeaders($headers)->postJson('/api/local/room/playback/state', [
            'status' => 'paused',
            'position_seconds' => 5,
        ]);
        $skipConflict->assertOk();
        $skipConflict->assertJsonPath('status', 'playing');
        $skipConflict->assertJsonPath('position_seconds', 5);
        $skipConflict->assertJsonPath('current_item.id', $item2['id']);
        $skipConflict->assertJsonPath('confirmed_at', null);

        $this->withHeaders($headers)->deleteJson('/api/local/room/queue/'.$item2['id'])->assertOk();

        $idleHold = $this->withHeaders($headers)->postJson('/api/local/room/playback/state', [
            'status' => 'playing',
            'position_seconds' => 7,
        ]);
        $idleHold->assertOk();
        $idleHold->assertJsonPath('status', 'idle');
        $idleHold->assertJsonPath('position_seconds', 7);
        $idleHold->assertJsonPath('confirmed_at', null);

        $endedAfterRemove = $this->withHeaders($headers)->postJson('/api/local/room/playback/state', [
            'status' => 'ended',
            'position_seconds' => 8,
        ]);
        $endedAfterRemove->assertOk();
        $endedAfterRemove->assertJsonPath('status', 'ended');
        $endedAfterRemove->assertJsonPath('position_seconds', 8);
        $endedAfterRemove->assertJsonPath('confirmed_at', null);

        $state = PlaybackState::query()->where('room_id', $room->id)->firstOrFail();
        $this->assertSame($session->id, $state->session_id);
        $this->assertNull($state->current_item_id);
    }

    public function test_play_command_waits_for_room_client_confirmation_before_timer_anchor(): void
    {
        $this->installLicense();
        $room = $this->makeRoom();
        $this->makeActiveSession($room);
        $token = $this->makeDeviceToken($room, Device::TYPE_ROOM_CLIENT);
        $headers = $this->deviceHeaders($token);

        $item = $this->postQueue($token, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'Satu')->json();
        Event::fake([RoomStateChanged::class]);

        $play = $this->withHeaders($headers)->postJson('/api/local/room/playback', ['action' => 'play']);
        $play->assertOk();
        $play->assertJsonPath('status', 'playing');
        $play->assertJsonPath('current_item.id', $item['id']);
        $play->assertJsonPath('position_seconds', 0);
        $play->assertJsonPath('confirmed_at', null);
        Event::assertDispatchedTimes(RoomStateChanged::class, 1);

        // Room Client masih menyiapkan sumber: laporan paused di posisi awal bukan konfirmasi audio.
        $preparing = $this->withHeaders($headers)->postJson('/api/local/room/playback/state', [
            'status' => 'paused',
            'position_seconds' => 0,
            'video_id' => 'dQw4w9WgXcQ',
        ]);
        $preparing->assertOk();
        $preparing->assertJsonPath('status', 'playing');
        $preparing->assertJsonPath('position_seconds', 0);
        $preparing->assertJsonPath('confirmed_at', null);
        Event::assertDispatchedTimes(RoomStateChanged::class, 1);

        $state = $this->withHeaders($headers)->getJson('/api/local/room/state');
        $state->assertOk();
        $state->assertJsonPath('playback.status', 'playing');
        $state->assertJsonPath('playback.confirmed_at', null);

        // Audio benar-benar mulai: laporan playing segera mengisi confirmed_at dan menyiarkan state.
        $started = $this->withHeaders($headers)->postJson('/api/local/room/playback/state', [
            'status' => 'playing',
            'position_seconds' => 1,
            'video_id' => 'dQw4w9WgXcQ',
        ]);
        $started->assertOk();
        $started->assertJsonPath('status', 'playing');
        $started->assertJsonPath('position_seconds', 1);
        $started->assertJsonPath('current_item.id', $item['id']);
        $this->assertNotNull($started->json('confirmed_at'));
        $this->assertStringEndsWith('+07:00', $started->json('confirmed_at'));

        Event::assertDispatchedTimes(RoomStateChanged::class, 2);
        Event::assertDispatched(RoomStateChanged::class, function (RoomStateChanged $event) {
            return $event->reason === 'playback.state'
                && ($event->payload['playback']['status'] ?? null) === 'playing'
                && ($event->payload['playback']['confirmed_at'] ?? null) !== null;
        });

        $state = $this->withHeaders($headers)->getJson('/api/local/room/state');
        $state->assertJsonPath('playback.confirmed_at', $started->json('confirmed_at'));
    }

    public function test_stale_preparing_report_cannot_rewind_confirmed_position_during_command_hold(): void
    {
        $this->installLicense();
        $room = $this->makeRoom();
        $this->makeActiveSession($room);
        $token = $this->makeDeviceToken($room, Device::TYPE_ROOM_CLIENT);
        $headers = $this->deviceHeaders($token);

        $this->postQueue($token, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'Satu');

        $this->withHeaders($headers)->postJson('/api/local/room/playback', ['action' => 'play'])->assertOk();

        $confirmed = $this->withHeaders($headers)->postJson('/api/local/room/playback/state', [
            'status' => 'playing',
            'position_seconds' => 10,
            'video_id' => 'dQw4w9WgXcQ',
        ]);
        $confirmed->assertOk();
        $confirmed->assertJsonPath('position_seconds', 10);
        $confirmedAt = $confirmed->json('confirmed_at');
        $this->assertNotNull($confirmedAt);
        Event::fake([RoomStateChanged::class]);

        $stale = $this->withHeaders($headers)->postJson('/api/local/room/playback/state', [
            'status' => 'paused',
            'position_seconds' => 2,
            'video_id' => 'dQw4w9WgXcQ',
        ]);
        $stale->assertOk();
        $stale->assertJsonPath('status', 'playing');
        $stale->assertJsonPath('position_seconds', 10);
        $stale->assertJsonPath('confirmed_at', $confirmedAt);
        Event::assertNotDispatched(RoomStateChanged::class);

        $this->travel(15)->seconds();

        $paused = $this->withHeaders($headers)->postJson('/api/local/room/playback/state', [
            'status' => 'paused',
            'position_seconds' => 12,
            'video_id' => 'dQw4w9WgXcQ',
        ]);
        $paused->assertOk();
        $paused->assertJsonPath('status', 'paused');
        $paused->assertJsonPath('position_seconds', 12);
    }

    public function test_volume_change_does_not_move_confirmed_anchor(): void
    {
        $this->installLicense();
        $room = $this->makeRoom();
        $this->makeActiveSession($room);
        $token = $this->makeDeviceToken($room, Device::TYPE_ROOM_CLIENT);
        $headers = $this->deviceHeaders($token);

        $this->postQueue($token, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'Satu');
        $this->withHeaders($headers)->postJson('/api/local/room/playback', ['action' => 'play'])->assertOk();
        $started = $this->withHeaders($headers)->postJson('/api/local/room/playback/state', [
            'status' => 'playing',
            'position_seconds' => 10,
            'video_id' => 'dQw4w9WgXcQ',
        ]);
        $started->assertOk();
        $confirmedAt = $started->json('confirmed_at');
        $updatedAt = $started->json('updated_at');
        $this->assertNotNull($confirmedAt);

        $this->travel(5)->seconds();
        $volume = $this->withHeaders($headers)->postJson('/api/local/room/playback', [
            'action' => 'volume',
            'volume' => 55,
        ]);
        $volume->assertOk();
        $volume->assertJsonPath('volume', 55);
        $volume->assertJsonPath('confirmed_at', $confirmedAt);
        $this->assertNotSame($updatedAt, $volume->json('updated_at'));

        $state = $this->withHeaders($headers)->getJson('/api/local/room/state');
        $state->assertJsonPath('playback.confirmed_at', $confirmedAt);
    }

    public function test_playback_state_broadcasts_only_on_confirmation_and_position_drift(): void
    {
        $this->installLicense();
        $room = $this->makeRoom();
        $this->makeActiveSession($room);
        $token = $this->makeDeviceToken($room, Device::TYPE_ROOM_CLIENT);
        $headers = $this->deviceHeaders($token);

        $this->postQueue($token, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'Satu');
        $this->withHeaders($headers)->postJson('/api/local/room/playback', ['action' => 'play'])->assertOk();
        Event::fake([RoomStateChanged::class]);

        $this->withHeaders($headers)->postJson('/api/local/room/playback/state', [
            'status' => 'paused',
            'position_seconds' => 0,
        ])->assertOk();
        Event::assertNotDispatched(RoomStateChanged::class);

        $this->withHeaders($headers)->postJson('/api/local/room/playback/state', [
            'status' => 'playing',
            'position_seconds' => 0,
            'video_id' => 'dQw4w9WgXcQ',
        ])->assertOk();
        Event::assertDispatchedTimes(RoomStateChanged::class, 1);

        $this->travel(10)->seconds();
        $this->withHeaders($headers)->postJson('/api/local/room/playback/state', [
            'status' => 'playing',
            'position_seconds' => 10,
            'video_id' => 'dQw4w9WgXcQ',
        ])->assertOk();
        Event::assertDispatchedTimes(RoomStateChanged::class, 1);

        $this->travel(5)->seconds();
        $this->withHeaders($headers)->postJson('/api/local/room/playback/state', [
            'status' => 'playing',
            'position_seconds' => 20,
            'video_id' => 'dQw4w9WgXcQ',
        ])->assertOk();
        Event::assertDispatchedTimes(RoomStateChanged::class, 2);
        Event::assertDispatched(RoomStateChanged::class, function (RoomStateChanged $event) {
            return $event->reason === 'playback.state'
                && ($event->payload['playback']['position_seconds'] ?? null) === 20;
        });
    }

    public function test_tablet_lock_blocks_tablet_mutations_but_not_room_client(): void
    {
        $this->installLicense();
        $room = $this->makeRoom();
        $this->makeActiveSession($room);
        $tabletToken = $this->makeDeviceToken($room, Device::TYPE_TABLET);
        $clientToken = $this->makeDeviceToken($room, Device::TYPE_ROOM_CLIENT);
        $room->update(['is_tablet_locked' => true]);

        $tabletQueue = $this->postQueue($tabletToken, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
        $this->assertErrorEnvelope($tabletQueue, 422, 'operation_rejected');
        $tabletQueue->assertJsonStructure(['errors' => ['room_id']]);

        $tabletPlay = $this->withHeaders($this->deviceHeaders($tabletToken))
            ->postJson('/api/local/room/playback', ['action' => 'play']);
        $this->assertErrorEnvelope($tabletPlay, 422, 'operation_rejected');
        $tabletPlay->assertJsonStructure(['errors' => ['room_id']]);

        $tabletInvalidPlay = $this->withHeaders($this->deviceHeaders($tabletToken))
            ->postJson('/api/local/room/playback', []);
        $this->assertErrorEnvelope($tabletInvalidPlay, 422, 'operation_rejected');
        $tabletInvalidPlay->assertJsonStructure(['errors' => ['room_id']]);

        $tabletState = $this->withHeaders($this->deviceHeaders($tabletToken))->getJson('/api/local/room/state');
        $tabletState->assertOk();
        $tabletState->assertJsonPath('tablet_locked', true);

        $clientQueue = $this->postQueue($clientToken, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'Klien');
        $clientQueue->assertCreated();
        $clientItemId = $clientQueue->json('id');

        $clientPlay = $this->withHeaders($this->deviceHeaders($clientToken))
            ->postJson('/api/local/room/playback', ['action' => 'play']);
        $clientPlay->assertOk();
        $clientPlay->assertJsonPath('status', 'playing');
        $clientPlay->assertJsonPath('current_item.id', $clientItemId);

        $clientQueueSecond = $this->postQueue($clientToken, 'https://www.youtube.com/watch?v=abcdefghijk', 'Klien Dua');
        $clientQueueSecond->assertCreated();
        $secondItemId = $clientQueueSecond->json('id');

        $tabletReport = $this->withHeaders($this->deviceHeaders($tabletToken))
            ->postJson('/api/local/room/playback/state', [
                'status' => 'paused',
                'position_seconds' => 5,
                'video_id' => 'abcdefghijk',
            ]);
        $this->assertErrorEnvelope($tabletReport, 422, 'operation_rejected');
        $tabletReport->assertJsonStructure(['errors' => ['room_id']]);

        $playback = PlaybackState::query()->where('room_id', $room->id)->firstOrFail();
        $this->assertSame(PlaybackState::STATUS_PLAYING, $playback->status);
        $this->assertSame($clientItemId, $playback->current_item_id);
        $this->assertSame(0, $playback->position_seconds);
        $this->assertSame(QueueItem::STATUS_PLAYING, QueueItem::query()->findOrFail($clientItemId)->status);
        $this->assertSame(QueueItem::STATUS_QUEUED, QueueItem::query()->findOrFail($secondItemId)->status);

        $clientReport = $this->withHeaders($this->deviceHeaders($clientToken))
            ->postJson('/api/local/room/playback/state', [
                'status' => 'playing',
                'position_seconds' => 12,
            ]);
        $clientReport->assertOk();
        $clientReport->assertJsonPath('status', 'playing');
        $clientReport->assertJsonPath('position_seconds', 12);
        $clientReport->assertJsonPath('current_item.id', $clientItemId);

        $tabletRemove = $this->withHeaders($this->deviceHeaders($tabletToken))
            ->deleteJson('/api/local/room/queue/'.$clientItemId);
        $this->assertErrorEnvelope($tabletRemove, 422, 'operation_rejected');

        $room->update(['is_tablet_locked' => false]);

        $tabletPause = $this->withHeaders($this->deviceHeaders($tabletToken))
            ->postJson('/api/local/room/playback', ['action' => 'pause']);
        $tabletPause->assertOk();
        $tabletPause->assertJsonPath('status', 'paused');
    }

    public function test_youtube_search_disabled_returns_503_code(): void
    {
        config([
            'youtube.search_enabled' => false,
            'youtube.search_url' => '',
        ]);

        $room = $this->makeRoom();
        $this->makeActiveSession($room);
        $token = $this->makeDeviceToken($room, Device::TYPE_ROOM_CLIENT);

        $response = $this->withHeaders($this->deviceHeaders($token))
            ->getJson('/api/local/room/youtube/search?q=lagu');
        $this->assertErrorEnvelope($response, 503, 'youtube_search_unavailable');
    }

    public function test_youtube_search_enabled_normalizes_caches_structures_and_handles_failure(): void
    {
        config([
            'youtube.search_enabled' => true,
            'youtube.search_url' => 'http://yt.test',
            'youtube.search_cache_seconds' => 60,
        ]);

        Http::fake(function (\Illuminate\Http\Client\Request $request) {
            if (str_contains($request->url(), 'q=lagu3')) {
                return Http::response(['message' => 'down'], 500);
            }

            return Http::response([
                'results' => [
                    [
                        'video_id' => 'dQw4w9WgXcQ',
                        'title' => 'Never Gonna Give You Up',
                        'channel_title' => 'Rick Astley',
                        'thumbnail_url' => 'https://img.example/rick.jpg',
                    ],
                    [
                        'video_id' => 'abcdefghijk',
                        'title' => 'Lagu Dua',
                        'channelTitle' => 'Channel Dua',
                    ],
                    [
                        'video_id' => 'bad',
                        'title' => 'Invalid',
                    ],
                ],
            ], 200);
        });

        $room = $this->makeRoom();
        $this->makeActiveSession($room);
        $token = $this->makeDeviceToken($room, Device::TYPE_ROOM_CLIENT);
        $headers = $this->deviceHeaders($token);

        $first = $this->withHeaders($headers)->getJson('/api/local/room/youtube/search?q=Lagu&maxResults=3');
        $first->assertOk();
        $first->assertJsonMissingPath('data');
        $results = $first->json();
        $this->assertCount(2, $results);
        $this->assertSame(
            ['video_id', 'title', 'channel_title', 'thumbnail_url', 'youtube_url'],
            array_keys($results[0]),
        );
        $this->assertSame('dQw4w9WgXcQ', $results[0]['video_id']);
        $this->assertSame('Never Gonna Give You Up', $results[0]['title']);
        $this->assertSame('Rick Astley', $results[0]['channel_title']);
        $this->assertSame('https://img.example/rick.jpg', $results[0]['thumbnail_url']);
        $this->assertSame('https://www.youtube.com/watch?v=dQw4w9WgXcQ', $results[0]['youtube_url']);
        $this->assertSame('abcdefghijk', $results[1]['video_id']);
        $this->assertSame('Channel Dua', $results[1]['channel_title']);
        $this->assertSame('https://img.youtube.com/vi/abcdefghijk/hqdefault.jpg', $results[1]['thumbnail_url']);
        $this->assertSame('https://www.youtube.com/watch?v=abcdefghijk', $results[1]['youtube_url']);

        Http::assertSentCount(1);

        $cached = $this->withHeaders($headers)->getJson('/api/local/room/youtube/search?q=lagu&maxResults=3');
        $cached->assertOk();
        $this->assertCount(2, $cached->json());
        Http::assertSentCount(1);

        $invalidMax = $this->withHeaders($headers)->getJson('/api/local/room/youtube/search?q=lagu&maxResults=20');
        $this->assertErrorEnvelope($invalidMax, 422, 'validation_error');
        $invalidMax->assertJsonStructure(['errors' => ['maxResults']]);

        $failed = $this->withHeaders($headers)->getJson('/api/local/room/youtube/search?q=lagu3');
        $this->assertErrorEnvelope($failed, 502, 'youtube_search_failed');
    }

    public function test_youtube_source_validates_video_id_and_rejects_when_disabled(): void
    {
        $room = $this->makeRoom();
        $token = $this->makeDeviceToken($room, Device::TYPE_ROOM_CLIENT);
        $headers = $this->deviceHeaders($token);

        config([
            'youtube.stream_enabled' => false,
            'youtube.source_url' => '',
        ]);

        $disabled = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/dQw4w9WgXcQ');
        $this->assertErrorEnvelope($disabled, 503, 'stream_unavailable');

        $invalid = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/not-valid');
        $this->assertErrorEnvelope($invalid, 422, 'validation_error');
        $invalid->assertJsonStructure(['errors' => ['video_id']]);
    }

    public function test_default_playback_volume_is_100_for_new_rooms_and_legacy_fallback(): void
    {
        $this->installLicense();
        $room = $this->makeRoom();

        $state = app(PlaybackService::class)->stateFor($room);
        $this->assertSame(100, $state->volume);
        $this->assertSame(100, $state->fresh()->volume);

        $fallback = Presented::playback(null, null);
        $this->assertSame(100, $fallback['volume']);
    }

    public function test_playback_volume_data_migration_sets_existing_rows_to_100(): void
    {
        $this->installLicense();
        $room = $this->makeRoom();
        $state = PlaybackState::create([
            'room_id' => $room->id,
            'status' => PlaybackState::STATUS_IDLE,
            'position_seconds' => 0,
            'volume' => 70,
        ]);

        $migration = require database_path('migrations/2026_12_20_090000_set_playback_states_volume_to_100.php');
        $migration->up();

        $this->assertSame(100, $state->refresh()->volume);
    }

    public function test_queue_channel_title_and_cached_duration_are_exposed_additively(): void
    {
        $this->installLicense();
        $room = $this->makeRoom();
        $this->makeActiveSession($room);
        $token = $this->makeDeviceToken($room, Device::TYPE_ROOM_CLIENT);
        $headers = $this->deviceHeaders($token);

        MediaCacheEntry::create([
            'video_id' => 'dQw4w9WgXcQ',
            'cache_key' => hash('sha256', 'dQw4w9WgXcQv1'),
            'file_path' => '/tmp/unused.mp4',
            'size_bytes' => 10,
            'duration_seconds' => 213,
            'codec' => MediaCacheEntry::CODEC_AV1,
            'engine' => MediaCacheEntry::ENGINE_YTDLP,
            'play_count' => 0,
        ]);

        $queued = $this->withHeaders($headers)->postJson('/api/local/room/queue', [
            'youtube_url' => 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            'title' => 'Never Gonna Give You Up',
            'channel_title' => 'Rick Astley',
        ]);
        $queued->assertCreated();
        $queued->assertJsonPath('channel_title', 'Rick Astley');

        $plain = $this->postQueue($token, 'https://www.youtube.com/watch?v=abcdefghijk', 'Tanpa Kanal');
        $plain->assertCreated();
        $plain->assertJsonPath('channel_title', '');

        $invalidChannel = $this->withHeaders($headers)->postJson('/api/local/room/queue', [
            'youtube_url' => 'https://www.youtube.com/watch?v=abcdefghijk',
            'channel_title' => str_repeat('a', 256),
        ]);
        $invalidChannel->assertStatus(422)->assertJsonStructure(['errors' => ['channel_title']]);

        $play = $this->withHeaders($headers)->postJson('/api/local/room/playback', ['action' => 'play']);
        $play->assertOk();
        $play->assertJsonPath('current_item.channel_title', 'Rick Astley');
        $play->assertJsonPath('duration_seconds', 213);

        $state = $this->withHeaders($headers)->getJson('/api/local/room/state');
        $state->assertOk();
        $state->assertJsonPath('playback.duration_seconds', 213);
        $state->assertJsonPath('queue.0.channel_title', 'Rick Astley');
    }
}
