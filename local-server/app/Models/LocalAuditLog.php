<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

class LocalAuditLog extends BaseModel
{
    protected $fillable = [
        'user_id',
        'actor_name',
        'action',
        'details_json',
        'synced_to_cloud_at',
    ];

    protected function casts(): array
    {
        return [
            'details_json' => 'array',
            'synced_to_cloud_at' => 'datetime',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
