<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

class SessionExtension extends BaseModel
{
    protected $fillable = [
        'karaoke_session_id',
        'room_id',
        'extension_request_id',
        'transaction_id',
        'approved_by_user_id',
        'duration_minutes',
        'amount',
        'is_paid',
        'period_start_at',
        'period_end_at',
    ];

    protected function casts(): array
    {
        return [
            'duration_minutes' => 'integer',
            'amount' => 'integer',
            'is_paid' => 'boolean',
            'period_start_at' => 'datetime',
            'period_end_at' => 'datetime',
        ];
    }

    public function session(): BelongsTo
    {
        return $this->belongsTo(KaraokeSession::class, 'karaoke_session_id');
    }

    public function room(): BelongsTo
    {
        return $this->belongsTo(Room::class);
    }

    public function transaction(): BelongsTo
    {
        return $this->belongsTo(Transaction::class);
    }
}
