<?php

namespace App\Models;

class SiteLicenseCache extends BaseModel
{
    protected $table = 'site_license_cache';

    protected $fillable = [
        'license_id',
        'site_code',
        'site_name',
        'payload_json',
        'signature',
        'status',
        'max_rooms',
        'offline_grace_days',
        'offline_days_count',
        'issued_at',
        'expires_at',
        'last_verified_online_at',
    ];

    protected function casts(): array
    {
        return [
            'payload_json' => 'array',
            'max_rooms' => 'integer',
            'offline_grace_days' => 'integer',
            'offline_days_count' => 'integer',
            'issued_at' => 'datetime',
            'expires_at' => 'datetime',
            'last_verified_online_at' => 'datetime',
        ];
    }
}
