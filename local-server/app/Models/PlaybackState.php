<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PlaybackState extends BaseModel
{
    public const STATUS_IDLE = 'idle';

    public const STATUS_PLAYING = 'playing';

    public const STATUS_PAUSED = 'paused';

    public const STATUS_ENDED = 'ended';

    protected $fillable = [
        'room_id',
        'session_id',
        'current_item_id',
        'status',
        'position_seconds',
        'volume',
        'confirmed_at',
    ];

    protected function casts(): array
    {
        return [
            'position_seconds' => 'integer',
            'volume' => 'integer',
            'confirmed_at' => 'datetime',
        ];
    }

    public function room(): BelongsTo
    {
        return $this->belongsTo(Room::class);
    }

    public function currentItem(): BelongsTo
    {
        return $this->belongsTo(QueueItem::class, 'current_item_id');
    }
}
