<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\KaraokeSession;
use App\Models\PlaybackState;
use App\Models\QueueItem;
use App\Models\Room;
use Illuminate\Support\Facades\Cache;

class PlaybackService
{
    public const ACTIONS = ['play', 'pause', 'skip', 'volume'];

    public const COMMAND_HOLD_SECONDS = 15;

    /** Toleransi mundur posisi saat laporan penyiapan tiba setelah konfirmasi audio. */
    public const POSITION_REWIND_TOLERANCE_SECONDS = 2;

    private const COMMAND_HOLD_CACHE_TTL_SECONDS = 60;

    public const REPORT_STATUSES = [
        PlaybackState::STATUS_IDLE,
        PlaybackState::STATUS_PLAYING,
        PlaybackState::STATUS_PAUSED,
        PlaybackState::STATUS_ENDED,
    ];

    public function activeSession(Room $room): ?KaraokeSession
    {
        return KaraokeSession::query()
            ->where('room_id', $room->id)
            ->where('status', KaraokeSession::STATUS_ACTIVE)
            ->latest('started_at')
            ->first();
    }

    public function stateFor(Room $room): PlaybackState
    {
        return PlaybackState::query()->firstOrCreate(
            ['room_id' => $room->id],
            ['status' => PlaybackState::STATUS_IDLE, 'position_seconds' => 0, 'volume' => 100],
        );
    }

    public function addItem(
        KaraokeSession $session,
        string $videoId,
        string $title,
        string $addedBy,
        string $channelTitle = '',
    ): QueueItem {
        $position = ((int) QueueItem::query()->where('session_id', $session->id)->max('position')) + 1;

        return QueueItem::create([
            'session_id' => $session->id,
            'youtube_url' => \App\Support\YouTubeUrl::canonicalUrl($videoId),
            'youtube_video_id' => $videoId,
            'title' => $title,
            'channel_title' => $channelTitle !== '' ? $channelTitle : null,
            'thumbnail_url' => \App\Support\YouTubeUrl::thumbnailUrl($videoId),
            'position' => $position,
            'status' => QueueItem::STATUS_QUEUED,
            'added_by' => $addedBy,
        ]);
    }

    public function removeItem(Room $room, string $itemId): void
    {
        $session = $this->activeSession($room);

        $item = $session
            ? QueueItem::query()->where('session_id', $session->id)->where('id', $itemId)->first()
            : null;

        if (! $item) {
            throw ApiException::notFound('Item antrean tidak ditemukan.');
        }

        $state = $this->stateFor($room);

        if ($state->current_item_id === $item->id) {
            $item->update(['status' => QueueItem::STATUS_SKIPPED]);

            $next = $this->nextQueued($session, $item->id);

            if ($next) {
                $next->update(['status' => QueueItem::STATUS_PLAYING]);
                $state->current_item_id = $next->id;
                $state->position_seconds = 0;
                $state->status = PlaybackState::STATUS_PLAYING;
            } else {
                $state->current_item_id = null;
                $state->position_seconds = 0;
                $state->status = PlaybackState::STATUS_IDLE;
            }

            $state->confirmed_at = null;
            $state->save();
            $this->rememberCommandHold($room, $state->status);
        } else {
            $item->delete();
        }

        $this->resequence($session);
    }

    public function command(
        Room $room,
        string $action,
        ?int $volume = null,
        ?int $positionSeconds = null,
        ?string $videoId = null,
    ): PlaybackState {
        $state = $this->stateFor($room);
        $session = $this->activeSession($room);
        $current = $state->current_item_id ? QueueItem::find($state->current_item_id) : null;

        switch ($action) {
            case 'play':
                if ($videoId !== null && $session) {
                    $item = QueueItem::query()
                        ->where('session_id', $session->id)
                        ->where('youtube_video_id', $videoId)
                        ->whereIn('status', [QueueItem::STATUS_QUEUED, QueueItem::STATUS_PLAYING])
                        ->orderBy('position')
                        ->first();

                    if ($item) {
                        if ($current && $current->id !== $item->id) {
                            $current->update(['status' => QueueItem::STATUS_SKIPPED]);
                        }

                        $item->update(['status' => QueueItem::STATUS_PLAYING]);
                        $state->current_item_id = $item->id;
                        $state->position_seconds = 0;
                        $current = $item;
                    }
                } elseif (! $current && $session) {
                    $next = $this->nextQueued($session);

                    if ($next) {
                        $next->update(['status' => QueueItem::STATUS_PLAYING]);
                        $state->current_item_id = $next->id;
                        $state->position_seconds = 0;
                        $current = $next;
                    }
                }

                if ($positionSeconds !== null) {
                    $state->position_seconds = max(0, $positionSeconds);
                }

                if ($current || $state->current_item_id) {
                    $state->status = PlaybackState::STATUS_PLAYING;
                }

                // Audio baru dianggap berjalan setelah Room Client mengonfirmasi.
                $state->confirmed_at = null;

                break;

            case 'pause':
                if ($state->current_item_id) {
                    $state->status = PlaybackState::STATUS_PAUSED;
                }

                break;

            case 'skip':
                if ($current) {
                    $current->update(['status' => QueueItem::STATUS_SKIPPED]);
                }

                $next = $session ? $this->nextQueued($session, $current?->id) : null;

                if ($next) {
                    $next->update(['status' => QueueItem::STATUS_PLAYING]);
                    $state->current_item_id = $next->id;
                    $state->position_seconds = 0;
                    $state->status = PlaybackState::STATUS_PLAYING;
                } else {
                    $state->current_item_id = null;
                    $state->position_seconds = 0;
                    $state->status = PlaybackState::STATUS_IDLE;
                }

                $state->confirmed_at = null;

                break;

            case 'volume':
                $state->volume = max(0, min(100, (int) ($volume ?? $state->volume)));

                break;
        }

        $state->session_id = $session?->id;
        $state->save();

        if (in_array($action, ['play', 'pause', 'skip'], true)) {
            $this->rememberCommandHold($room, $state->status);
        }

        return $state->fresh();
    }

    public function reportState(Room $room, string $status, int $positionSeconds, ?string $videoId = null): PlaybackState
    {
        $state = $this->stateFor($room);
        $session = $this->activeSession($room);

        $statusHeld = $this->shouldIgnoreReportedStatus($room, $status);

        if (! $statusHeld) {
            $state->status = $status;
        }

        $effectiveStatus = $state->status;
        $reportedPosition = max(0, $positionSeconds);

        // Laporan paused sisa proses penyiapan bisa tiba setelah audio dikonfirmasi;
        // jangan biarkan laporan itu memundurkan posisi yang sudah berjalan.
        if (
            $statusHeld
            && $status === PlaybackState::STATUS_PAUSED
            && $effectiveStatus === PlaybackState::STATUS_PLAYING
            && $state->confirmed_at !== null
            && $reportedPosition + self::POSITION_REWIND_TOLERANCE_SECONDS < (int) $state->position_seconds
        ) {
            $reportedPosition = (int) $state->position_seconds;
        }

        $state->position_seconds = $reportedPosition;

        if ($videoId !== null && $session) {
            $item = QueueItem::query()
                ->where('session_id', $session->id)
                ->where('youtube_video_id', $videoId)
                ->whereIn('status', [QueueItem::STATUS_QUEUED, QueueItem::STATUS_PLAYING])
                ->orderBy('position')
                ->first();

            if ($item && $state->current_item_id !== $item->id) {
                $state->current_item_id = $item->id;

                if ($effectiveStatus === PlaybackState::STATUS_PLAYING) {
                    $item->update(['status' => QueueItem::STATUS_PLAYING]);
                }
            }
        }

        // Laporan playing dari Room Client adalah bukti audio benar-benar berjalan;
        // jadikan waktunya dasar ekstrapolasi posisi untuk semua klien. Laporan
        // paused yang tertahan selama hold hanyalah sisa penyiapan, bukan konfirmasi.
        if (
            $status === PlaybackState::STATUS_PLAYING
            && $effectiveStatus === PlaybackState::STATUS_PLAYING
            && $state->current_item_id
        ) {
            $state->confirmed_at = now();
        }

        $state->session_id = $session?->id;
        $state->save();

        return $state->fresh();
    }

    private function rememberCommandHold(Room $room, string $status): void
    {
        Cache::put(
            $this->commandHoldKey($room),
            [
                'status' => $status,
                'held_until' => now()->addSeconds(self::COMMAND_HOLD_SECONDS)->getTimestamp(),
            ],
            self::COMMAND_HOLD_CACHE_TTL_SECONDS,
        );
    }

    private function shouldIgnoreReportedStatus(Room $room, string $status): bool
    {
        if (! in_array($status, [PlaybackState::STATUS_PLAYING, PlaybackState::STATUS_PAUSED], true)) {
            return false;
        }

        $hold = Cache::get($this->commandHoldKey($room));

        if (! is_array($hold)) {
            return false;
        }

        $heldStatus = $hold['status'] ?? null;
        $heldUntil = $hold['held_until'] ?? null;

        if (! is_string($heldStatus) || ! is_numeric($heldUntil)) {
            return false;
        }

        if (now()->getTimestamp() >= (int) $heldUntil) {
            return false;
        }

        return $status !== $heldStatus;
    }

    private function commandHoldKey(Room $room): string
    {
        return 'playback.command_hold:'.$room->id;
    }

    public function nextQueued(KaraokeSession $session, ?string $excludeId = null): ?QueueItem
    {
        return QueueItem::query()
            ->where('session_id', $session->id)
            ->where('status', QueueItem::STATUS_QUEUED)
            ->when($excludeId !== null, fn ($q) => $q->where('id', '!=', $excludeId))
            ->orderBy('position')
            ->orderBy('created_at')
            ->first();
    }

    public function resequence(?KaraokeSession $session): void
    {
        if (! $session) {
            return;
        }

        $items = QueueItem::query()
            ->where('session_id', $session->id)
            ->whereIn('status', [QueueItem::STATUS_QUEUED, QueueItem::STATUS_PLAYING])
            ->orderBy('position')
            ->orderBy('created_at')
            ->get();

        foreach ($items->values() as $index => $item) {
            if ((int) $item->position !== $index + 1) {
                $item->update(['position' => $index + 1]);
            }
        }
    }
}
