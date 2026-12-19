<?php

namespace App\Http\Controllers\Api\Local;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Device;
use App\Models\MediaCacheEntry;
use App\Models\PlaybackState;
use App\Models\Room;
use App\Models\QueueItem;
use App\Services\AuditLogger;
use App\Services\PlaybackService;
use App\Services\Presented;
use App\Services\Realtime;
use App\Services\RoomCatalogService;
use App\Services\RoomStateService;
use App\Support\YouTubeUrl;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class RoomClientController extends Controller
{
    public function __construct(
        protected RoomStateService $state,
        protected PlaybackService $playback,
        protected AuditLogger $audit,
    ) {}

    public function state(Request $request)
    {
        return response()->json($this->state->state($this->room($request)));
    }

    public function catalog(Request $request, RoomCatalogService $catalog)
    {
        $this->room($request);

        $data = $request->validate([
            'q' => ['nullable', 'string', 'max:100'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:'.RoomCatalogService::MAX_PER_PAGE],
            'sort' => ['nullable', Rule::in(RoomCatalogService::SORTS)],
        ]);

        return response()->json($catalog->paginate(
            (string) ($data['q'] ?? ''),
            (int) ($data['page'] ?? 1),
            (int) ($data['per_page'] ?? RoomCatalogService::DEFAULT_PER_PAGE),
            (string) ($data['sort'] ?? 'recent'),
        ));
    }

    public function realtimeConfig(Request $request)
    {
        $key = (string) config('broadcasting.connections.reverb.key', '');

        if ($key === '') {
            throw new ApiException('realtime_unavailable', 'Realtime belum dikonfigurasi.', 503);
        }

        return response()->json(['key' => $key]);
    }

    public function addQueue(Request $request)
    {
        $device = $this->device($request);
        $room = $this->room($request);

        $this->assertNotLockedForTablet($device, $room);

        $data = $request->validate([
            'youtube_url' => ['required', 'string', 'max:2048'],
            'title' => ['nullable', 'string', 'max:255'],
            'channel_title' => ['nullable', 'string', 'max:255'],
        ]);

        $videoId = YouTubeUrl::extractVideoId($data['youtube_url']);

        if ($videoId === null) {
            throw ApiException::validation(['youtube_url' => ['URL YouTube tidak valid.']]);
        }

        $session = $this->playback->activeSession($room);

        if (! $session) {
            throw ApiException::operationRejected([], 'Tidak ada sesi aktif di ruangan ini.');
        }

        $item = $this->playback->addItem(
            $session,
            $videoId,
            (string) ($data['title'] ?? ''),
            $device->device_type,
            (string) ($data['channel_title'] ?? ''),
        );

        $this->audit->log('queue.added', [
            'room_id' => $room->id,
            'session_id' => $session->id,
            'queue_item_id' => $item->id,
            'youtube_video_id' => $videoId,
        ], $device);

        Realtime::roomState($room, 'queue.added');

        return response()->json(Presented::queueItem($item), 201);
    }

    public function removeQueue(Request $request, string $itemId)
    {
        $device = $this->device($request);
        $room = $this->room($request);

        $this->assertNotLockedForTablet($device, $room);

        if (! Str::isUuid($itemId)) {
            throw ApiException::notFound('Item antrean tidak ditemukan.');
        }

        $existed = QueueItem::query()
            ->where('id', $itemId)
            ->whereHas('session', fn ($q) => $q->where('room_id', $room->id)->where('status', \App\Models\KaraokeSession::STATUS_ACTIVE))
            ->exists();

        $this->playback->removeItem($room, $itemId);

        $this->audit->log('queue.removed', [
            'room_id' => $room->id,
            'queue_item_id' => $itemId,
            'existed' => $existed,
        ], $device);

        Realtime::roomState($room, 'queue.removed');

        return response()->json(['deleted' => true, 'id' => $itemId]);
    }

    public function playback(Request $request)
    {
        $device = $this->device($request);
        $room = $this->room($request);

        if ($device->device_type === Device::TYPE_TABLET) {
            $this->assertNotLockedForTablet($device, $room);
        }

        if (! $this->playback->activeSession($room)) {
            throw ApiException::conflict('Tidak ada sesi aktif di ruangan ini.');
        }

        $data = $request->validate([
            'action' => ['required', Rule::in(PlaybackService::ACTIONS)],
            'video_id' => ['nullable', 'string', 'max:32'],
            'volume' => ['nullable', 'integer', 'min:0', 'max:100'],
            'position_seconds' => ['nullable', 'integer', 'min:0'],
        ]);

        $videoId = null;

        if (isset($data['video_id']) && $data['video_id'] !== '') {
            $videoId = YouTubeUrl::extractVideoId($data['video_id']);
        }

        $state = $this->playback->command(
            $room,
            $data['action'],
            isset($data['volume']) ? (int) $data['volume'] : null,
            isset($data['position_seconds']) ? (int) $data['position_seconds'] : null,
            $videoId,
        );

        $current = $state->current_item_id ? QueueItem::query()->find($state->current_item_id) : null;

        $this->audit->log('playback.'.$data['action'], [
            'room_id' => $room->id,
            'video_id' => $videoId,
            'volume' => $data['volume'] ?? null,
        ], $device);

        Realtime::roomState($room, 'playback.'.$data['action']);

        return response()->json(Presented::playback($state, $current, $this->cachedDuration($current)));
    }

    public function playbackState(Request $request)
    {
        $device = $this->device($request);
        $room = $this->room($request);

        $this->assertNotLockedForTablet($device, $room);

        $data = $request->validate([
            'status' => ['required', Rule::in(PlaybackService::REPORT_STATUSES)],
            'position_seconds' => ['required', 'integer', 'min:0'],
            'video_id' => ['nullable', 'string', 'max:32'],
        ]);

        $existing = PlaybackState::query()->where('room_id', $room->id)->first();
        $before = [
            'status' => $existing?->status,
            'item' => $existing?->current_item_id,
            'confirmed' => $existing?->confirmed_at !== null,
            'position' => (int) ($existing?->position_seconds ?? 0),
            'anchor' => $existing?->confirmed_at,
            'playing' => $existing?->status === PlaybackState::STATUS_PLAYING,
        ];
        $reportedAt = now();

        $state = $this->playback->reportState(
            $room,
            $data['status'],
            (int) $data['position_seconds'],
            $data['video_id'] ?? null,
        );

        $changed = $before['status'] !== $state->status
            || $before['item'] !== $state->current_item_id
            || (! $before['confirmed'] && $state->confirmed_at !== null);

        // Seek/pemulihan: laporan yang menyimpang jauh dari ekstrapolasi perlu
        // disiarkan agar tablet dan Room Client lain ikut menyesuaikan. Laporan
        // yang ditahan lalu di-clamp ke posisi semula bukan perubahan.
        $positionChanged = $before['position'] !== (int) $state->position_seconds;
        $anchorChanged = $before['anchor']?->getTimestamp() !== $state->confirmed_at?->getTimestamp();
        if (
            ! $changed
            && $before['playing']
            && $before['confirmed']
            && $before['anchor'] !== null
            && ($positionChanged || $anchorChanged)
        ) {
            $expected = $before['position'] + max(0, $reportedAt->getTimestamp() - $before['anchor']->getTimestamp());
            $changed = abs((int) $state->position_seconds - $expected) > PlaybackService::POSITION_REWIND_TOLERANCE_SECONDS;
        }

        if ($changed) {
            Realtime::roomState($room, 'playback.state');
        }

        $current = $state->current_item_id ? QueueItem::query()->find($state->current_item_id) : null;

        return response()->json(Presented::playback($state, $current, $this->cachedDuration($current)));
    }

    protected function cachedDuration(?QueueItem $item): ?int
    {
        if (! $item) {
            return null;
        }

        $duration = MediaCacheEntry::query()
            ->where('video_id', $item->youtube_video_id)
            ->value('duration_seconds');

        return $duration !== null ? (int) $duration : null;
    }

    protected function device(Request $request): Device
    {
        $device = $request->attributes->get('device');

        if (! $device instanceof Device) {
            throw ApiException::unauthenticated('Token perangkat diperlukan.');
        }

        return $device;
    }

    protected function room(Request $request): Room
    {
        $room = $this->device($request)->room;

        if (! $room) {
            throw ApiException::notFound('Ruangan tidak ditemukan.');
        }

        return $room;
    }

    protected function assertNotLockedForTablet(Device $device, Room $room): void
    {
        if ($device->device_type === Device::TYPE_TABLET && $room->is_tablet_locked) {
            throw ApiException::operationRejected(
                ['room_id' => ['Tablet ruangan sedang dikunci.']],
                'Tablet ruangan sedang dikunci oleh kasir.'
            );
        }
    }
}
