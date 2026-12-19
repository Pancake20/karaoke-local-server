<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PairingCode extends BaseModel
{
    protected $fillable = ['room_id', 'code', 'expires_at', 'used_at'];

    protected function casts(): array
    {
        return [
            'expires_at' => 'datetime',
            'used_at' => 'datetime',
        ];
    }

    public function room(): BelongsTo
    {
        return $this->belongsTo(Room::class);
    }
}
