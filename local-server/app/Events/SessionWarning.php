<?php

namespace App\Events;

use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcast;
use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;

class SessionWarning implements ShouldBroadcast
{
    use Dispatchable, SerializesModels;

    public function __construct(
        public string $roomId,
        public string $sessionId,
        public int $remainingSeconds,
        public string $message,
    ) {}

    public function broadcastOn(): array
    {
        return [new PrivateChannel('room.'.$this->roomId)];
    }

    public function broadcastAs(): string
    {
        return 'session.warning';
    }

    public function broadcastWith(): array
    {
        return [
            'room_id' => $this->roomId,
            'session_id' => $this->sessionId,
            'remaining_seconds' => $this->remainingSeconds,
            'message' => $this->message,
            'server_time' => now()->toIso8601String(),
        ];
    }
}
