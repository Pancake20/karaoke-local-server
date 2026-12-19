<?php

namespace App\Services;

use App\Models\KaraokeSession;
use App\Models\MediaCacheEntry;
use App\Models\PlaybackState;
use App\Models\QueueItem;
use App\Models\Room;

class RoomStateService
{
    public function __construct(protected LicenseService $license) {}

    public function state(Room $room): array
    {
        $room->loadMissing('roomType');

        $session = KaraokeSession::query()
            ->where('room_id', $room->id)
            ->where('status', KaraokeSession::STATUS_ACTIVE)
            ->latest('started_at')
            ->first();

        $allItems = $session
            ? QueueItem::query()->where('session_id', $session->id)->orderBy('position')->orderBy('created_at')->get()
            : collect();

        $queue = $allItems
            ->filter(fn (QueueItem $item) => in_array($item->status, [QueueItem::STATUS_QUEUED, QueueItem::STATUS_PLAYING], true))
            ->values();

        $playbackState = PlaybackState::query()->where('room_id', $room->id)->first();
        $currentItem = null;
        $durationSeconds = null;

        if ($playbackState?->current_item_id) {
            $currentItem = $allItems->firstWhere('id', $playbackState->current_item_id)
                ?? QueueItem::find($playbackState->current_item_id);
        }

        if ($currentItem?->youtube_video_id) {
            $duration = MediaCacheEntry::query()
                ->where('video_id', $currentItem->youtube_video_id)
                ->value('duration_seconds');
            $durationSeconds = $duration !== null ? (int) $duration : null;
        }

        return [
            'room' => [
                'id' => $room->id,
                'name' => $room->name,
                'room_type_name' => $room->roomType?->name ?? '',
                'hourly_rate' => (int) $room->hourly_rate,
            ],
            'session' => $session ? Presented::session($session) : null,
            'remaining_seconds' => $session ? $session->remainingSeconds() : 0,
            'queue' => $queue->map(fn (QueueItem $item) => Presented::queueItem($item))->all(),
            'playback' => Presented::playback($playbackState, $currentItem, $durationSeconds),
            'tablet_locked' => (bool) $room->is_tablet_locked,
            'license' => $this->license->info(),
            'branding' => Presented::branding(),
            'server_time' => now()->toIso8601String(),
        ];
    }
}
