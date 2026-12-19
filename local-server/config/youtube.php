<?php

return [

    /*
    |--------------------------------------------------------------------------
    | YouTube.js sidecar (best-effort search + source proxy)
    |--------------------------------------------------------------------------
    |
    | The local server talks to an internal YouTube.js sidecar. Search can also
    | use the official YouTube Data API as a fallback provider. Features are
    | disabled by default; missing configuration returns the contract error
    | codes 503 youtube_search_unavailable / 503 stream_unavailable.
    |
    */

    'search_enabled' => (bool) env('YOUTUBE_SEARCH_ENABLED', false),

    'search_provider' => (string) env('YOUTUBE_SEARCH_PROVIDER', 'sidecar'),

    'search_url' => (string) env('YOUTUBE_SEARCH_URL', env('YOUTUBE_SIDECAR_URL', '')),

    'data_api_key' => (string) env('YOUTUBE_DATA_API_KEY', ''),

    /*
    |--------------------------------------------------------------------------
    | Local MP4 source pipeline (ffmpeg stream-copy mux + signed Range serving)
    |--------------------------------------------------------------------------
    |
    | Provider URLs are held only for the synchronous /source request. Artifacts
    | are stored privately under storage/app/youtube-mux and removed once the
    | provider expiry passes.
    |
    */

    'stream_enabled' => (bool) env('YOUTUBE_STREAM_ENABLED', false),

    'source_url' => (string) env('YOUTUBE_STREAM_URL', env('YOUTUBE_SIDECAR_URL', '')),

    'timeout' => (int) env('YOUTUBE_SIDECAR_TIMEOUT', 14),

    'search_cache_seconds' => (int) env('YOUTUBE_SEARCH_CACHE_SECONDS', 600),

    'search_empty_cache_seconds' => (int) env('YOUTUBE_SEARCH_EMPTY_CACHE_SECONDS', 30),

    'search_per_device_per_minute' => (int) env('YOUTUBE_SEARCH_PER_DEVICE_PER_MINUTE', 60),

    'ffmpeg_path' => (string) env('YOUTUBE_FFMPEG_PATH', '/usr/bin/ffmpeg'),

    'ffprobe_path' => (string) env('YOUTUBE_FFPROBE_PATH', '/usr/bin/ffprobe'),

    'mux_dir' => storage_path('app/youtube-mux'),

    'mux' => [
        'duration_seconds' => (int) env('YOUTUBE_MUX_DURATION_SECONDS', 900),
        'source_mb' => (int) env('YOUTUBE_MUX_SOURCE_MB', 96),
        'output_mb' => (int) env('YOUTUBE_MUX_OUTPUT_MB', 192),
        'disk_mb' => (int) env('YOUTUBE_MUX_DISK_MB', 512),
        'download_timeout' => (int) env('YOUTUBE_MUX_DOWNLOAD_TIMEOUT', 45),
        'process_timeout' => (int) env('YOUTUBE_MUX_PROCESS_TIMEOUT', 90),
        'concurrency' => (int) env('YOUTUBE_MUX_CONCURRENCY', 1),
    ],

    'ytdlp' => [
        'enabled' => (bool) env('YOUTUBE_YTDLP_ENABLED', false),
        'path' => (string) env('YOUTUBE_YTDLP_PATH', '/usr/local/bin/yt-dlp'),
        'format' => (string) env('YOUTUBE_YTDLP_FORMAT', 'bv*[ext=mp4][height<=720]+ba[ext=m4a]/b[ext=mp4][height<=720]'),
        'timeout' => (int) env('YOUTUBE_YTDLP_TIMEOUT', 150),
        'max_mb' => (int) env('YOUTUBE_YTDLP_MAX_MB', 192),
        'ttl_seconds' => (int) env('YOUTUBE_YTDLP_TTL_SECONDS', 21600),
    ],

    /*
    |--------------------------------------------------------------------------
    | Local YouTube media cache (AV1 720p, cache-on-play, LRU eviction)
    |--------------------------------------------------------------------------
    |
    | Downloaded AV1 artifacts live under cache.dir and are indexed in
    | media_cache_entries. Entries are served via short-lived signed URLs and
    | evicted least-recently-played first when quota or disk-free targets fail.
    |
    */

    'cache' => [
        'enabled' => (bool) env('YOUTUBE_CACHE_ENABLED', false),
        'dir' => (string) (env('YOUTUBE_CACHE_DIR') ?: storage_path('app/youtube-cache')),
        'max_mb' => (int) env('YOUTUBE_CACHE_MAX_MB', 102400),
        'low_water_percent' => (int) env('YOUTUBE_CACHE_LOW_WATER_PERCENT', 90),
        'min_free_mb' => (int) env('YOUTUBE_CACHE_MIN_FREE_MB', 15360),
        'min_age_seconds' => (int) env('YOUTUBE_CACHE_MIN_AGE_SECONDS', 3600),
        'signed_url_ttl_seconds' => (int) env('YOUTUBE_CACHE_SIGNED_URL_TTL_SECONDS', 21600),
    ],

];
