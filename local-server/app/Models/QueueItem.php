<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

class QueueItem extends BaseModel
{
    public const STATUS_QUEUED = 'queued';

    public const STATUS_PLAYING = 'playing';

    public const STATUS_PLAYED = 'played';

    public const STATUS_SKIPPED = 'skipped';

    protected $fillable = [
        'session_id',
        'youtube_url',
        'youtube_video_id',
        'title',
        'channel_title',
        'thumbnail_url',
        'position',
        'status',
        'added_by',
    ];

    protected function casts(): array
    {
        return [
            'position' => 'integer',
        ];
    }

    public function session(): BelongsTo
    {
        return $this->belongsTo(KaraokeSession::class, 'session_id');
    }
}
