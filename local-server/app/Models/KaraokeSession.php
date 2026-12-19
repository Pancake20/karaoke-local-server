<?php

namespace App\Models;

use App\Models\Concerns\ResolvesUuidRouteBinding;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class KaraokeSession extends BaseModel
{
    use ResolvesUuidRouteBinding;

    public const STATUS_ACTIVE = 'active';

    public const STATUS_ENDED = 'ended';

    protected $fillable = [
        'room_id',
        'cashier_id',
        'status',
        'duration_minutes',
        'rate_per_hour',
        'started_at',
        'scheduled_end_at',
        'actual_end_at',
        'total_amount',
        'warning_sent_at',
    ];

    protected function casts(): array
    {
        return [
            'duration_minutes' => 'integer',
            'rate_per_hour' => 'integer',
            'total_amount' => 'integer',
            'started_at' => 'datetime',
            'scheduled_end_at' => 'datetime',
            'actual_end_at' => 'datetime',
            'warning_sent_at' => 'datetime',
        ];
    }

    public function room(): BelongsTo
    {
        return $this->belongsTo(Room::class);
    }

    public function cashier(): BelongsTo
    {
        return $this->belongsTo(User::class, 'cashier_id');
    }

    public function queueItems(): HasMany
    {
        return $this->hasMany(QueueItem::class, 'session_id')->orderBy('position');
    }

    public function transaction(): HasOne
    {
        return $this->hasOne(Transaction::class, 'session_id');
    }

    public function transactions(): HasMany
    {
        return $this->hasMany(Transaction::class, 'session_id')->orderBy('paid_at');
    }

    public function waitressCalls(): HasMany
    {
        return $this->hasMany(WaitressCall::class, 'karaoke_session_id');
    }

    /**
     * A session is prepaid once at least one transaction was recorded upfront
     * (billing_minutes is only set by prepaid start/extend payments).
     */
    public function isPrepaid(): bool
    {
        if ($this->relationLoaded('transactions')) {
            return $this->transactions->contains(
                fn (Transaction $transaction) => $transaction->billing_minutes !== null
            );
        }

        return $this->transactions()->whereNotNull('billing_minutes')->exists();
    }

    public function isActive(): bool
    {
        return $this->status === self::STATUS_ACTIVE;
    }

    public function remainingSeconds(): int
    {
        return max(0, (int) ($this->scheduled_end_at->getTimestamp() - now()->getTimestamp()));
    }
}
