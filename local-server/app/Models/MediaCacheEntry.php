<?php

namespace App\Models;

class MediaCacheEntry extends BaseModel
{
    public const CODEC_AV1 = 'av01';

    public const CODEC_H264 = 'h264';

    public const ENGINE_YTDLP = 'ytdlp';

    public const ENGINE_SIDECAR = 'sidecar';

    protected $fillable = [
        'video_id',
        'cache_key',
        'file_path',
        'size_bytes',
        'duration_seconds',
        'codec',
        'engine',
        'last_played_at',
        'play_count',
    ];

    protected function casts(): array
    {
        return [
            'size_bytes' => 'integer',
            'duration_seconds' => 'integer',
            'play_count' => 'integer',
            'last_played_at' => 'datetime',
        ];
    }
}
