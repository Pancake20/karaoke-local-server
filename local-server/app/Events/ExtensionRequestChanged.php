<?php

namespace App\Events;

use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcastNow;
use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;

class ExtensionRequestChanged implements ShouldBroadcastNow
{
    use Dispatchable, SerializesModels;

    public function __construct(
        public string $action,
        public array $extensionRequest,
        public string $roomId,
        public string $roomName,
    ) {}

    public function broadcastOn(): array
    {
        return [
            new PrivateChannel('site.notifications'),
            new PrivateChannel('room.'.$this->roomId),
        ];
    }

    public function broadcastAs(): string
    {
        return 'extension.request.changed';
    }

    public function broadcastWith(): array
    {
        return [
            'action' => $this->action,
            'request' => $this->extensionRequest,
            'room' => [
                'id' => $this->roomId,
                'name' => $this->roomName,
            ],
            'server_time' => now()->toIso8601String(),
        ];
    }
}
