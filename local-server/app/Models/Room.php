<?php

namespace App\Models;

use App\Models\Concerns\ResolvesUuidRouteBinding;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class Room extends BaseModel
{
    use ResolvesUuidRouteBinding;

    public const STATUS_AVAILABLE = 'available';

    public const STATUS_OCCUPIED = 'occupied';

    public const STATUS_MAINTENANCE = 'maintenance';

    protected $fillable = [
        'name',
        'room_type_id',
        'hourly_rate',
        'status',
        'is_tablet_locked',
    ];

    protected function casts(): array
    {
        return [
            'hourly_rate' => 'integer',
            'is_tablet_locked' => 'boolean',
        ];
    }

    public function roomType(): BelongsTo
    {
        return $this->belongsTo(RoomType::class);
    }

    public function devices(): HasMany
    {
        return $this->hasMany(Device::class);
    }

    public function pairingCodes(): HasMany
    {
        return $this->hasMany(PairingCode::class);
    }

    public function sessions(): HasMany
    {
        return $this->hasMany(KaraokeSession::class);
    }

    public function activeSession(): HasOne
    {
        return $this->hasOne(KaraokeSession::class)->where('status', KaraokeSession::STATUS_ACTIVE)->latest('started_at');
    }

    public function playbackState(): HasOne
    {
        return $this->hasOne(PlaybackState::class);
    }

    public function transactions(): HasMany
    {
        return $this->hasMany(Transaction::class);
    }

    public function waitressCalls(): HasMany
    {
        return $this->hasMany(WaitressCall::class);
    }

    public function hasActiveSession(): bool
    {
        return $this->sessions()->where('status', KaraokeSession::STATUS_ACTIVE)->exists();
    }
}
