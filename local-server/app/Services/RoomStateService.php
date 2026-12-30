<?php

namespace App\Services;

use App\Models\FnbOrder;
use App\Models\KaraokeSession;
use App\Models\MediaCacheEntry;
use App\Models\PlaybackState;
use App\Models\QueueItem;
use App\Models\Room;
use App\Models\SessionExtensionRequest;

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

        $sessionBill = null;
        $activeFnbOrdersCount = 0;
        $pendingExtensionRequest = null;
        $latestExtensionRequest = null;

        if ($session) {
            $session->load([
                'paidExtensions',
                'fnbOrders.room',
                'fnbOrders.items',
                'fnbOrders.processedBy',
                'fnbOrders.deliveredBy',
                'fnbOrders.rejectedBy',
            ]);
            $sessionBill = Presented::sessionBill($session);
            $activeFnbOrdersCount = (int) $sessionBill['active_orders_count'];

            $extRequests = SessionExtensionRequest::query()
                ->with(['room', 'resolvedBy'])
                ->where('karaoke_session_id', $session->id)
                ->orderByDesc('requested_at')
                ->orderByDesc('id')
                ->get();

            $pending = $extRequests->firstWhere('status', SessionExtensionRequest::STATUS_PENDING);
            $latest = $extRequests->first();

            $pendingExtensionRequest = $pending ? Presented::extensionRequest($pending) : null;
            $latestExtensionRequest = $latest ? Presented::extensionRequest($latest) : null;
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
            'active_fnb_orders_count' => $activeFnbOrdersCount,
            'pending_extension_request' => $pendingExtensionRequest,
            'latest_extension_request' => $latestExtensionRequest,
            'session_bill' => $sessionBill,
            'server_time' => now()->toIso8601String(),
        ];
    }
}
