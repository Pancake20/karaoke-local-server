<?php

namespace App\Events;

use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcast;
use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;

class WaitressCallChanged implements ShouldBroadcast
{
    use Dispatchable, SerializesModels;

    public function __construct(
        public string $action,
        public array $call,
        public string $roomId,
        public string $roomName,
    ) {}

    public function broadcastOn(): array
    {
        return [new PrivateChannel('site.waitress')];
    }

    public function broadcastAs(): string
    {
        return 'waitress.call';
    }

    public function broadcastWith(): array
    {
        return [
            'action' => $this->action,
            'call' => $this->call,
            'room' => [
                'id' => $this->roomId,
                'name' => $this->roomName,
            ],
            'server_time' => now()->toIso8601String(),
        ];
    }
}
