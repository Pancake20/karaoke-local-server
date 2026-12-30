<?php

namespace App\Events;

use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcastNow;
use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;

class FnbOrderChanged implements ShouldBroadcastNow
{
    use Dispatchable, SerializesModels;

    public function __construct(
        public string $action,
        public array $order,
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
        return 'fnb.order.changed';
    }

    public function broadcastWith(): array
    {
        return [
            'action' => $this->action,
            'order' => $this->order,
            'room' => [
                'id' => $this->roomId,
                'name' => $this->roomName,
            ],
            'server_time' => now()->toIso8601String(),
        ];
    }
}
