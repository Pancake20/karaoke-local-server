<?php

namespace App\Models;

use App\Models\Concerns\ResolvesUuidRouteBinding;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class FnbOrder extends BaseModel
{
    use ResolvesUuidRouteBinding;

    public const STATUS_PENDING = 'pending';

    public const STATUS_PROCESSING = 'processing';

    public const STATUS_DELIVERED = 'delivered';

    public const STATUS_REJECTED = 'rejected';

    public const STATUSES = [
        self::STATUS_PENDING,
        self::STATUS_PROCESSING,
        self::STATUS_DELIVERED,
        self::STATUS_REJECTED,
    ];

    public const ACTIVE_STATUSES = [
        self::STATUS_PENDING,
        self::STATUS_PROCESSING,
    ];

    protected $fillable = [
        'room_id',
        'karaoke_session_id',
        'device_id',
        'status',
        'subtotal_amount',
        'is_settled',
        'note',
        'rejection_reason',
        'ordered_at',
        'processed_at',
        'processed_by_user_id',
        'delivered_at',
        'delivered_by_user_id',
        'rejected_at',
        'rejected_by_user_id',
        'stock_restored_at',
    ];

    protected function casts(): array
    {
        return [
            'subtotal_amount' => 'integer',
            'is_settled' => 'boolean',
            'ordered_at' => 'datetime',
            'processed_at' => 'datetime',
            'delivered_at' => 'datetime',
            'rejected_at' => 'datetime',
            'stock_restored_at' => 'datetime',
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

    public function items(): HasMany
    {
        return $this->hasMany(FnbOrderItem::class, 'fnb_order_id')->orderBy('created_at');
    }

    public function processedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'processed_by_user_id');
    }

    public function deliveredBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'delivered_by_user_id');
    }

    public function rejectedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'rejected_by_user_id');
    }
}
