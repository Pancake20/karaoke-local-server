<?php

namespace App\Models;

use App\Models\Concerns\ResolvesUuidRouteBinding;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class WaitressCall extends BaseModel
{
    use ResolvesUuidRouteBinding;

    public const STATUS_PENDING = 'pending';

    public const STATUS_RESOLVED = 'resolved';

    public const RESOLUTION_RESOLVED_BY_STAFF = 'resolved_by_staff';

    public const RESOLUTION_SESSION_ENDED = 'session_ended';

    protected $fillable = [
        'room_id',
        'karaoke_session_id',
        'device_id',
        'status',
        'requested_at',
        'resolved_at',
        'resolved_by_user_id',
        'resolution',
    ];

    protected function casts(): array
    {
        return [
            'requested_at' => 'datetime',
            'resolved_at' => 'datetime',
        ];
    }

    public function room(): BelongsTo
    {
        return $this->belongsTo(Room::class);
    }

    public function session(): BelongsTo
    {
        return $this->belongsTo(KaraokeSession::class, 'karaoke_session_id');
    }

    public function device(): BelongsTo
    {
        return $this->belongsTo(Device::class);
    }

    public function resolvedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'resolved_by_user_id');
    }

    public function scopePending(Builder $query): Builder
    {
        return $query->where('status', self::STATUS_PENDING);
    }
}
