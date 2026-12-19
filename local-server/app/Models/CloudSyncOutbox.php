<?php

namespace App\Models;

class CloudSyncOutbox extends BaseModel
{
    protected $table = 'cloud_sync_outbox';

    protected $fillable = [
        'type',
        'payload_json',
        'attempts',
        'available_at',
        'sent_at',
        'last_error',
    ];

    protected function casts(): array
    {
        return [
            'payload_json' => 'array',
            'attempts' => 'integer',
            'available_at' => 'datetime',
            'sent_at' => 'datetime',
        ];
    }
}
