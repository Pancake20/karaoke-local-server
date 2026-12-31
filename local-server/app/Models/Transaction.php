<?php

namespace App\Models;

use App\Models\Concerns\ResolvesUuidRouteBinding;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Transaction extends BaseModel
{
    use ResolvesUuidRouteBinding;

    public const METHOD_CASH = 'cash';

    public const METHOD_QRIS_STATIC = 'qris_static';

    public const METHOD_TRANSFER = 'transfer';

    public const METHOD_EDC = 'edc';

    public const METHODS = [
        self::METHOD_CASH,
        self::METHOD_QRIS_STATIC,
        self::METHOD_TRANSFER,
        self::METHOD_EDC,
    ];

    protected $fillable = [
        'session_id',
        'room_id',
        'cashier_id',
        'cashier_shift_id',
        'amount',
        'payment_method',
        'receipt_number',
        'paid_at',
        'cash_received',
        'change_amount',
        'note',
        'idempotency_key',
        'idempotency_action',
        'billing_minutes',
        'period_start_at',
        'period_end_at',
        'synced_to_cloud_at',
    ];

    protected function casts(): array
    {
        return [
            'amount' => 'integer',
            'cash_received' => 'integer',
            'change_amount' => 'integer',
            'billing_minutes' => 'integer',
            'paid_at' => 'datetime',
            'period_start_at' => 'datetime',
            'period_end_at' => 'datetime',
            'synced_to_cloud_at' => 'datetime',
        ];
    }

    public function isPrepaid(): bool
    {
        return $this->billing_minutes !== null;
    }

    public function session(): BelongsTo
    {
        return $this->belongsTo(KaraokeSession::class, 'session_id');
    }

    public function room(): BelongsTo
    {
        return $this->belongsTo(Room::class);
    }

    public function cashier(): BelongsTo
    {
        return $this->belongsTo(User::class, 'cashier_id');
    }

    public function cashierShift(): BelongsTo
    {
        return $this->belongsTo(CashierShift::class, 'cashier_shift_id');
    }
}
