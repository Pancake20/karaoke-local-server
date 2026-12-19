<?php

namespace App\Services;

use App\Events\RoomStateChanged;
use App\Events\SiteMonitoringChanged;
use App\Models\KaraokeSession;
use App\Models\Room;
use Illuminate\Support\Facades\Log;
use Throwable;

final class Realtime
{
    /**
     * Broadcast the full RoomState for a room (contract §3 event room.state).
     */
    public static function roomState(Room $room, string $reason = 'room.state'): void
    {
        $room = $room->fresh();

        if (! $room) {
            return;
        }

        $state = app(RoomStateService::class)->state($room);

        $payload = array_merge($state, [
            'room_id' => $room->id,
            'reason' => $reason,
        ]);

        try {
            event(new RoomStateChanged($room->id, $reason, $payload));
        } catch (Throwable $exception) {
            Log::warning('room.state broadcast failed', [
                'room_id' => $room->id,
                'reason' => $reason,
                'error' => $exception->getMessage(),
            ]);
        }
    }

    /**
     * Broadcast a monitoring snapshot to private-site.monitoring.
     */
    public static function siteMonitoring(?Room $room = null, string $reason = 'room.state'): void
    {
        if ($room) {
            $room = $room->fresh();
        }

        if ($room) {
            $roomId = $room->id;
            $roomStatus = $room->status;
        } else {
            $active = KaraokeSession::query()
                ->where('status', KaraokeSession::STATUS_ACTIVE)
                ->latest('started_at')
                ->first();
            $roomId = $active?->room_id;
            $roomStatus = $active?->room?->status ?? 'available';
        }

        $activeSessions = KaraokeSession::query()->where('status', KaraokeSession::STATUS_ACTIVE)->count();
        $license = app(LicenseService::class)->info();

        event(new SiteMonitoringChanged($roomId, $roomStatus, $activeSessions, $license, $reason));
    }
}
