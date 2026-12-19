<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\MediaCacheEntry;
use App\Services\YouTube\DataApiSearchProvider;
use App\Services\YouTube\MediaCache;
use App\Services\YouTube\PlaybackSourceMuxer;
use App\Services\YouTube\SearchProvider;
use App\Services\YouTube\SidecarSearchProvider;
use App\Support\YouTubeUrl;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\URL;
use Throwable;

class YouTubeService
{
    public function __construct(
        protected SidecarSearchProvider $sidecarSearch,
        protected DataApiSearchProvider $dataApiSearch,
        protected PlaybackSourceMuxer $muxer,
        protected MediaCache $mediaCache,
    ) {}

    /**
     * Keyword search through the configured provider (best effort).
     *
     * @return array<int, array{video_id:string,title:string,channel_title:string,thumbnail_url:string,youtube_url:string}>
     */
    public function search(string $query, int $maxResults, ?string $deviceKey = null): array
    {
        $provider = $this->searchProvider();

        if (! config('youtube.search_enabled') || $provider === null || ! $provider->available()) {
            throw new ApiException('youtube_search_unavailable', 'Pencarian YouTube tidak tersedia.', 503);
        }

        $normalizedQuery = mb_strtolower(trim($query));
        $cacheKey = 'youtube_search:'.sha1($normalizedQuery.'|'.$maxResults);
        $cached = Cache::get($cacheKey);

        if (is_array($cached)) {
            return $cached;
        }

        $this->enforceSearchQuota($deviceKey);

        $results = $this->normalizeSearchResults($provider->search($query, $maxResults, $deviceKey));
        $cacheSeconds = $results === []
            ? (int) config('youtube.search_empty_cache_seconds', 30)
            : (int) config('youtube.search_cache_seconds', 600);

        Cache::put($cacheKey, $results, now()->addSeconds(max(1, $cacheSeconds)));

        return $results;
    }

    protected function enforceSearchQuota(?string $deviceKey): void
    {
        $limit = max(1, (int) config('youtube.search_per_device_per_minute', 60));
        $key = 'youtube-search:'.(($deviceKey !== null && $deviceKey !== '') ? $deviceKey : 'anonymous');

        if (RateLimiter::tooManyAttempts($key, $limit)) {
            throw ApiException::tooManyRequests(
                RateLimiter::availableIn($key),
                'Terlalu banyak permintaan pencarian. Coba lagi nanti.',
            );
        }

        RateLimiter::hit($key, 60);
    }

    protected function searchProvider(): ?SearchProvider
    {
        return match ((string) config('youtube.search_provider', 'sidecar')) {
            'sidecar' => $this->sidecarSearch,
            'dataapi' => $this->dataApiSearch,
            default => null,
        };
    }

    /**
     * @param  array<int, array<string, mixed>>  $items
     * @return array<int, array{video_id:string,title:string,channel_title:string,thumbnail_url:string,youtube_url:string}>
     */
    protected function normalizeSearchResults(array $items): array
    {
        $results = [];

        foreach ($items as $item) {
            if (! is_array($item)) {
                continue;
            }

            $rawId = $item['video_id'] ?? $item['videoId'] ?? $item['id'] ?? null;
            $videoId = is_string($rawId) ? YouTubeUrl::validId($rawId) : null;

            if (! $videoId) {
                continue;
            }

            $results[] = [
                'video_id' => $videoId,
                'title' => (string) ($item['title'] ?? ''),
                'channel_title' => (string) ($item['channel_title'] ?? $item['channelTitle'] ?? $item['author'] ?? ''),
                'thumbnail_url' => (string) ($item['thumbnail_url'] ?? $item['thumbnailUrl'] ?? YouTubeUrl::thumbnailUrl($videoId)),
                'youtube_url' => (string) ($item['youtube_url'] ?? $item['youtubeUrl'] ?? YouTubeUrl::canonicalUrl($videoId)),
            ];
        }

        return $results;
    }

    /**
     * Resolve and prepare a short-lived local playback source through the
     * YouTube.js sidecar and the ffmpeg stream-copy mux pipeline.
     *
     * @return array{provider:string,stream_url:string,mime_type:string,expires_at:?string}
     */
    public function source(string $videoId): array
    {
        if (! YouTubeUrl::validId($videoId)) {
            throw ApiException::validation(['video_id' => ['ID video harus 11 karakter.']]);
        }

        @set_time_limit(0);

        if (! config('youtube.stream_enabled') || trim((string) config('youtube.source_url')) === '') {
            throw $this->sourceUnavailable();
        }

        if ($this->mediaCache->enabled()) {
            $cached = $this->sourceFromCache($videoId);

            if ($cached !== null) {
                return $cached;
            }
        }

        return $this->sourceFromLegacyPipeline($videoId);
    }

    /**
     * @return array{provider:string,stream_url:string,mime_type:string,expires_at:?string}|null
     */
    private function sourceFromCache(string $videoId): ?array
    {
        $cached = $this->mediaCache->lookup($videoId);

        if ($cached !== null) {
            return $this->presentCachedSource($videoId, $cached);
        }

        if (! config('youtube.ytdlp.enabled', false)) {
            return null;
        }

        try {
            $fetched = $this->mediaCache->fetchViaYtdlp($videoId);
        } catch (Throwable) {
            Log::warning('youtube.cache.fetch_exception', ['video_id' => $videoId]);

            return null;
        }

        if ($fetched === null) {
            return null;
        }

        try {
            if ($fetched['codec'] === MediaCacheEntry::CODEC_AV1) {
                $stored = $this->mediaCache->store($videoId, $fetched['path'], [
                    'engine' => MediaCacheEntry::ENGINE_YTDLP,
                ]);

                if ($stored === null) {
                    return null;
                }

                $this->safeEvict();

                return $this->presentCachedSource($videoId, $stored);
            }

            $ttl = max(1, (int) config('youtube.cache.signed_url_ttl_seconds', 21600));
            $artifact = $this->muxer->publish($videoId, $fetched['path'], now()->addSeconds($ttl));

            return $this->presentSource($videoId, $artifact);
        } catch (Throwable) {
            Log::warning('youtube.cache.publish_failed', ['video_id' => $videoId]);

            return null;
        } finally {
            $this->cleanupTemp($fetched['path']);
        }
    }

    /**
     * @return array{provider:string,stream_url:string,mime_type:string,expires_at:?string}
     */
    private function sourceFromLegacyPipeline(string $videoId): array
    {
        try {
            [$source, $expiresAt] = $this->resolveSidecarSource($videoId);
        } catch (ApiException) {
            return $this->sourceFromYtdlp($videoId);
        }

        if ($source['mode'] === 'adaptive') {
            $this->muxer->validateProviderUrl($source['video']['url']);
            $this->muxer->validateProviderUrl($source['audio']['url']);
        } else {
            $this->muxer->validateProviderUrl($source['stream_url']);
        }

        try {
            $artifact = $this->muxer->ensure($videoId, $source, $expiresAt);
        } catch (ApiException) {
            return $this->sourceFromYtdlp($videoId);
        }

        return $this->presentArtifact($videoId, $artifact, MediaCacheEntry::ENGINE_SIDECAR);
    }

    /**
     * @return array{0:array<string, mixed>,1:Carbon}
     */
    private function resolveSidecarSource(string $videoId): array
    {
        try {
            $response = Http::acceptJson()
                ->timeout(max(1, (int) config('youtube.timeout', 14)))
                ->get(rtrim((string) config('youtube.source_url'), '/').'/source/'.$videoId);
        } catch (Throwable) {
            throw $this->sourceUnavailable();
        }

        if (! $response->successful()) {
            throw $this->sourceUnavailable();
        }

        $data = $response->json();

        if (! is_array($data)) {
            throw $this->sourceUnavailable();
        }

        $expiresRaw = $data['expires_at'] ?? $data['expiresAt'] ?? null;

        if (! is_string($expiresRaw) || trim($expiresRaw) === '') {
            throw $this->sourceUnavailable();
        }

        try {
            $expiresAt = Carbon::parse($expiresRaw)->timezone(config('app.timezone', 'Asia/Jakarta'));
        } catch (Throwable) {
            throw $this->sourceUnavailable();
        }

        if ($expiresAt->getTimestamp() <= now()->getTimestamp()) {
            throw $this->sourceUnavailable();
        }

        $mode = $data['mode'] ?? 'muxed';

        if ($mode === 'adaptive') {
            $video = $data['video'] ?? null;
            $audio = $data['audio'] ?? null;

            if (! is_array($video) || ! is_array($audio)
                || ! is_string($video['url'] ?? null) || ! is_string($audio['url'] ?? null)) {
                throw $this->sourceUnavailable();
            }

            return [[
                'mode' => 'adaptive',
                'video' => ['url' => $video['url']],
                'audio' => ['url' => $audio['url']],
            ], $expiresAt];
        }

        if ($mode === 'muxed') {
            $streamUrl = $data['stream_url'] ?? $data['url'] ?? null;

            if (! is_string($streamUrl) || $streamUrl === '') {
                throw $this->sourceUnavailable();
            }

            return [[
                'mode' => 'muxed',
                'stream_url' => $streamUrl,
                'mime_type' => (string) ($data['mime_type'] ?? $data['mimeType'] ?? 'video/mp4'),
            ], $expiresAt];
        }

        throw $this->sourceUnavailable();
    }

    /**
     * @return array{provider:string,stream_url:string,mime_type:string,expires_at:?string}
     */
    private function sourceFromYtdlp(string $videoId): array
    {
        $ttl = max(1, (int) config('youtube.ytdlp.ttl_seconds', 21600));
        $artifact = $this->muxer->ensureViaYtdlp($videoId, now()->addSeconds($ttl));

        return $this->presentArtifact($videoId, $artifact, MediaCacheEntry::ENGINE_YTDLP);
    }

    /**
     * Store AV1 legacy artifacts opportunistically while serving non-AV1 ones as-is.
     *
     * @param  array{path:string,expires_at:Carbon,size:int}  $artifact
     * @return array{provider:string,stream_url:string,mime_type:string,expires_at:?string}
     */
    private function presentArtifact(string $videoId, array $artifact, string $engine): array
    {
        if ($this->mediaCache->enabled()) {
            try {
                $stored = $this->mediaCache->storeArtifact($videoId, $artifact['path'], $engine);

                if ($stored !== null) {
                    $this->safeEvict();

                    return $this->presentCachedSource($videoId, $stored);
                }
            } catch (Throwable) {
                Log::warning('youtube.cache.store_exception', ['video_id' => $videoId]);
            }
        }

        return $this->presentSource($videoId, $artifact);
    }

    /**
     * @param  array{path:string,size:int}  $artifact
     * @return array{provider:string,stream_url:string,mime_type:string,expires_at:?string}
     */
    private function presentCachedSource(string $videoId, array $artifact): array
    {
        $ttl = max(1, (int) config('youtube.cache.signed_url_ttl_seconds', 21600));

        return $this->presentSource($videoId, [
            'path' => $artifact['path'],
            'expires_at' => now()->addSeconds($ttl),
            'size' => (int) $artifact['size'],
        ]);
    }

    private function safeEvict(): void
    {
        try {
            $this->mediaCache->evict();
        } catch (Throwable) {
            Log::warning('youtube.cache.evict_failed', ['reason' => 'exception']);
        }
    }

    private function cleanupTemp(string $path): void
    {
        if (is_file($path)) {
            @unlink($path);
        }
    }

    /**
     * @param  array{path:string,expires_at:Carbon,size:int}  $artifact
     * @return array{provider:string,stream_url:string,mime_type:string,expires_at:?string}
     */
    private function presentSource(string $videoId, array $artifact): array
    {
        $signedStreamUrl = URL::temporarySignedRoute(
            'room.playback.stream',
            $artifact['expires_at'],
            ['videoId' => $videoId],
            false,
        );

        return [
            'provider' => 'youtubejs',
            'stream_url' => $signedStreamUrl,
            'mime_type' => 'video/mp4',
            'expires_at' => Presented::iso($artifact['expires_at']),
        ];
    }

    /**
     * @return array{path:string,expires_at:Carbon,size:int}|null
     */
    public function streamArtifact(string $videoId): ?array
    {
        if (! YouTubeUrl::validId($videoId)) {
            return null;
        }

        if ($this->mediaCache->enabled()) {
            return $this->mediaCache->find($videoId) ?? $this->muxer->find($videoId);
        }

        return $this->muxer->find($videoId);
    }

    private function sourceUnavailable(): ApiException
    {
        return new ApiException('stream_unavailable', 'Sumber playback tidak tersedia.', 503);
    }
}
