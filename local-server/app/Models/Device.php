<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Device extends BaseModel
{
    public const TYPE_ROOM_CLIENT = 'room_client';

    public const TYPE_TABLET = 'tablet';

    public const ONLINE_WINDOW_MINUTES = 2;

    protected $fillable = [
        'room_id',
        'device_type',
        'device_token_hash',
        'paired_at',
        'last_seen_at',
    ];

    protected $hidden = ['device_token_hash'];

    protected function casts(): array
    {
        return [
            'paired_at' => 'datetime',
            'last_seen_at' => 'datetime',
        ];
    }

    public function room(): BelongsTo
    {
        return $this->belongsTo(Room::class);
    }

    public function isOnline(): bool
    {
        return $this->last_seen_at !== null
            && $this->last_seen_at->gte(now()->subMinutes(self::ONLINE_WINDOW_MINUTES));
    }
}
