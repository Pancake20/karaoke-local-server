<?php

namespace App\Events;

use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcast;
use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;

class SiteMonitoringChanged implements ShouldBroadcast
{
    use Dispatchable, SerializesModels;

    public function __construct(
        public ?string $roomId,
        public string $roomStatus,
        public int $activeSessions,
        public array $license,
        public string $reason = 'room.state',
    ) {}

    public function broadcastOn(): array
    {
        return [new PrivateChannel('site.monitoring')];
    }

    public function broadcastAs(): string
    {
        return 'site.monitoring';
    }

    public function broadcastWith(): array
    {
        return [
            'room_id' => $this->roomId,
            'room_status' => $this->roomStatus,
            'active_sessions' => $this->activeSessions,
            'license' => $this->license,
            'reason' => $this->reason,
            'server_time' => now()->toIso8601String(),
        ];
    }
}
