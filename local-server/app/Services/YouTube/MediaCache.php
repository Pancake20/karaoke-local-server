<?php

namespace App\Services\YouTube;

use App\Models\MediaCacheEntry;
use App\Support\YouTubeUrl;
use Illuminate\Contracts\Cache\Lock;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Symfony\Component\Process\Exception\ProcessTimedOutException;
use Symfony\Component\Process\Process;
use Throwable;

class MediaCache
{
    private const PROFILE_VERSION = 'v1';

    private const LOCK_NAME = 'youtube:cache:lock';

    private const LOCK_SECONDS = 300;

    private const MAX_HEIGHT = 720;

    private const BYTES_PER_MB = 1048576;

    private const AV1_FORMAT = 'bv*[vcodec^=av01][ext=mp4][height<=720]+ba[ext=m4a]/bv*[ext=mp4][height<=720]+ba[ext=m4a]/b[ext=mp4][height<=720]';

    public function enabled(): bool
    {
        return (bool) config('youtube.cache.enabled', false);
    }

    public function cacheKey(string $videoId): string
    {
        return hash('sha256', $videoId.self::PROFILE_VERSION);
    }

    /**
     * Verify and touch a cached artifact for playback.
     *
     * @return array{path:string,size:int,codec:string,duration_seconds:?int}|null
     */
    public function lookup(string $videoId): ?array
    {
        if (YouTubeUrl::validId($videoId) === null) {
            return null;
        }

        try {
            $entry = MediaCacheEntry::query()->where('video_id', $videoId)->first();
        } catch (Throwable $e) {
            Log::warning('youtube.cache.lookup_failed', ['video_id' => $videoId, 'reason' => 'db']);

            return null;
        }

        if ($entry === null) {
            return null;
        }

        $file = $this->validEntryFile($entry);

        if ($file === null) {
            return null;
        }

        $entry->last_played_at = now();
        $entry->play_count = (int) $entry->play_count + 1;

        try {
            $entry->save();
        } catch (Throwable $e) {
            Log::warning('youtube.cache.touch_failed', ['video_id' => $videoId]);
        }

        return $this->artifactForEntry($entry, $file['path'], $file['size']);
    }

    /**
     * Resolve a cached artifact without touching LRU metadata.
     *
     * @return array{path:string,size:int,codec:string,duration_seconds:?int}|null
     */
    public function find(string $videoId): ?array
    {
        if (YouTubeUrl::validId($videoId) === null) {
            return null;
        }

        try {
            $entry = MediaCacheEntry::query()->where('video_id', $videoId)->first();
        } catch (Throwable $e) {
            Log::warning('youtube.cache.find_failed', ['video_id' => $videoId, 'reason' => 'db']);

            return null;
        }

        if ($entry === null) {
            return null;
        }

        $file = $this->validEntryFile($entry);

        if ($file === null) {
            return null;
        }

        return $this->artifactForEntry($entry, $file['path'], $file['size']);
    }

    /**
     * Check that an entry's cache file is present and matches its stored size.
     * Read-only: does not touch LRU metadata or delete stale rows.
     */
    public function verify(MediaCacheEntry $entry): bool
    {
        $path = (string) $entry->file_path;

        if (! $this->isInsideCacheDir($path) || ! is_file($path)) {
            return false;
        }

        clearstatcache(true, $path);
        $size = @filesize($path);

        return $size !== false && $size > 0 && (int) $size === (int) $entry->size_bytes;
    }

    /**
     * Verify a media file with ffprobe.
     *
     * @return array{codec:string,width:int,height:int,duration_seconds:int}|null
     */
    public function probe(string $path): ?array
    {
        if (! is_file($path)) {
            return null;
        }

        $ffprobe = trim((string) config('youtube.ffprobe_path', '/usr/bin/ffprobe'));

        if ($ffprobe === '' || ! is_executable($ffprobe)) {
            Log::warning('youtube.cache.probe_failed', ['reason' => 'ffprobe_missing']);

            return null;
        }

        $process = new Process([
            $ffprobe,
            '-v', 'error',
            '-print_format', 'json',
            '-show_format',
            '-show_streams',
            $path,
        ]);
        $process->setTimeout(30.0);

        try {
            $process->run();
        } catch (Throwable $e) {
            Log::warning('youtube.cache.probe_failed', [
                'reason' => $e instanceof ProcessTimedOutException ? 'timeout' : 'process_error',
            ]);

            return null;
        }

        if (! $process->isSuccessful()) {
            Log::warning('youtube.cache.probe_failed', [
                'reason' => 'exit_nonzero',
                'exit_code' => $process->getExitCode(),
                'stderr' => mb_substr(trim($process->getErrorOutput()), 0, 300),
            ]);

            return null;
        }

        $data = json_decode($process->getOutput(), true);

        if (! is_array($data)) {
            return null;
        }

        $videoStream = null;

        foreach (($data['streams'] ?? []) as $stream) {
            if (! is_array($stream) || ($stream['codec_type'] ?? null) !== 'video') {
                continue;
            }

            if ((int) ($stream['disposition']['attached_pic'] ?? 0) === 1) {
                continue;
            }

            $videoStream = $stream;
            break;
        }

        if ($videoStream === null) {
            return null;
        }

        $rawCodec = strtolower((string) ($videoStream['codec_name'] ?? ''));
        $codec = match ($rawCodec) {
            'av1', 'av01' => MediaCacheEntry::CODEC_AV1,
            'h264', 'avc1' => MediaCacheEntry::CODEC_H264,
            default => $rawCodec,
        };

        $height = (int) ($videoStream['height'] ?? 0);
        $width = (int) ($videoStream['width'] ?? 0);
        $durationRaw = $data['format']['duration'] ?? $videoStream['duration'] ?? null;

        if ($codec === '' || $height <= 0 || ! is_numeric($durationRaw) || (float) $durationRaw <= 0) {
            return null;
        }

        $duration = (int) round((float) $durationRaw);

        if ($duration <= 0) {
            return null;
        }

        return [
            'codec' => $codec,
            'width' => $width,
            'height' => $height,
            'duration_seconds' => $duration,
        ];
    }

    /**
     * Validate, publish atomically, and register a temp MP4 in the cache.
     *
     * @param  array{engine?:string}  $meta
     * @return array{path:string,size:int,codec:string,duration_seconds:?int}|null
     */
    public function store(string $videoId, string $tmpPath, array $meta = []): ?array
    {
        if (YouTubeUrl::validId($videoId) === null) {
            return null;
        }

        if (! is_file($tmpPath) || is_link($tmpPath)) {
            return null;
        }

        clearstatcache(true, $tmpPath);
        $size = @filesize($tmpPath);

        if ($size === false || $size <= 0 || $size > $this->maxBytes()) {
            Log::warning('youtube.cache.store_rejected', ['video_id' => $videoId, 'reason' => 'size']);

            return null;
        }

        $probe = $this->probe($tmpPath);

        if ($probe === null) {
            Log::warning('youtube.cache.store_rejected', ['video_id' => $videoId, 'reason' => 'probe']);

            return null;
        }

        if ($probe['codec'] !== MediaCacheEntry::CODEC_AV1) {
            Log::warning('youtube.cache.store_rejected', ['video_id' => $videoId, 'reason' => 'codec']);

            return null;
        }

        if ($probe['height'] <= 0 || $probe['height'] > self::MAX_HEIGHT) {
            Log::warning('youtube.cache.store_rejected', ['video_id' => $videoId, 'reason' => 'resolution']);

            return null;
        }

        if ($probe['duration_seconds'] > $this->maxDurationSeconds()) {
            Log::warning('youtube.cache.store_rejected', ['video_id' => $videoId, 'reason' => 'duration']);

            return null;
        }

        $engine = (string) ($meta['engine'] ?? MediaCacheEntry::ENGINE_YTDLP);

        if (! in_array($engine, [MediaCacheEntry::ENGINE_YTDLP, MediaCacheEntry::ENGINE_SIDECAR], true)) {
            $engine = MediaCacheEntry::ENGINE_YTDLP;
        }

        $lock = $this->acquireLock(10);

        if ($lock === null) {
            Log::warning('youtube.cache.store_failed', ['video_id' => $videoId, 'reason' => 'lock']);

            return null;
        }

        try {
            $dir = $this->cacheDir(true);

            if ($dir === null) {
                Log::warning('youtube.cache.store_failed', ['video_id' => $videoId, 'reason' => 'dir']);

                return null;
            }

            $cacheKey = $this->cacheKey($videoId);
            $targetPath = $dir.'/'.hash('sha256', $cacheKey).'.mp4';
            $partPath = $targetPath.'.part';
            @unlink($partPath);

            if (! @rename($tmpPath, $partPath)) {
                if (! @copy($tmpPath, $partPath)) {
                    @unlink($partPath);
                    Log::warning('youtube.cache.store_failed', ['video_id' => $videoId, 'reason' => 'stage']);

                    return null;
                }

                @unlink($tmpPath);
            }

            @chmod($partPath, 0600);
            clearstatcache(true, $partPath);
            $partSize = @filesize($partPath);

            if ($partSize === false || (int) $partSize !== (int) $size) {
                @unlink($partPath);

                return null;
            }

            if (! @rename($partPath, $targetPath)) {
                @unlink($partPath);
                Log::warning('youtube.cache.store_failed', ['video_id' => $videoId, 'reason' => 'publish']);

                return null;
            }

            @chmod($targetPath, 0600);

            $previousPath = null;

            try {
                $entry = MediaCacheEntry::query()->where('video_id', $videoId)->first();

                if ($entry === null) {
                    $entry = MediaCacheEntry::query()->create([
                        'video_id' => $videoId,
                        'cache_key' => $cacheKey,
                        'file_path' => $targetPath,
                        'size_bytes' => (int) $size,
                        'duration_seconds' => (int) $probe['duration_seconds'],
                        'codec' => $probe['codec'],
                        'engine' => $engine,
                        'last_played_at' => now(),
                        'play_count' => 0,
                    ]);
                } else {
                    $previousPath = (string) $entry->file_path;
                    $entry->fill([
                        'cache_key' => $cacheKey,
                        'file_path' => $targetPath,
                        'size_bytes' => (int) $size,
                        'duration_seconds' => (int) $probe['duration_seconds'],
                        'codec' => $probe['codec'],
                        'engine' => $engine,
                        'last_played_at' => now(),
                        'play_count' => 0,
                    ]);
                    $entry->save();
                }
            } catch (Throwable $e) {
                @unlink($targetPath);
                Log::warning('youtube.cache.store_failed', ['video_id' => $videoId, 'reason' => 'db']);

                return null;
            }

            if ($previousPath !== null && $previousPath !== $targetPath && $this->isInsideCacheDir($previousPath)) {
                @unlink($previousPath);
            }

            return $this->artifactForEntry($entry, $targetPath, (int) $size);
        } finally {
            $this->releaseLock($lock);
        }
    }

    /**
     * Download a song with the AV1-first yt-dlp format into a temp file.
     * Caller must unlink the returned path when done.
     *
     * @return array{path:string,size:int,codec:string,duration_seconds:int,engine:string}|null
     */
    public function fetchViaYtdlp(string $videoId): ?array
    {
        if (YouTubeUrl::validId($videoId) === null) {
            return null;
        }

        if (! config('youtube.ytdlp.enabled', false)) {
            return null;
        }

        $binary = trim((string) config('youtube.ytdlp.path', '/usr/local/bin/yt-dlp'));
        $ffmpeg = trim((string) config('youtube.ffmpeg_path', '/usr/bin/ffmpeg'));

        if ($binary === '' || ! is_executable($binary)) {
            $this->logFetchFailure($videoId, 'binary_missing', null, '');

            return null;
        }

        if ($ffmpeg === '' || ! is_executable($ffmpeg)) {
            $this->logFetchFailure($videoId, 'ffmpeg_missing', null, '');

            return null;
        }

        $dir = $this->cacheDir(true);

        if ($dir === null) {
            $this->logFetchFailure($videoId, 'dir_unavailable', null, '');

            return null;
        }

        $maxBytes = $this->maxBytes();
        $timeout = max(1, (int) config('youtube.ytdlp.timeout', 150));
        $base = $dir.'/.tmp-'.hash('sha256', $videoId).'-ytdlp-'.bin2hex(random_bytes(8));
        $command = [
            $binary,
            '--no-config',
            '--no-playlist',
            '--no-warnings',
            '--no-progress',
            '--no-cache-dir',
            '--no-part',
            '--socket-timeout', '15',
            '--retries', '3',
            '--max-filesize', (string) $maxBytes,
            '--match-filter', 'duration <= '.$this->maxDurationSeconds(),
            '-f', self::AV1_FORMAT,
            '--merge-output-format', 'mp4',
            '--ffmpeg-location', $ffmpeg,
            '-o', $base.'.%(ext)s',
            '--',
            YouTubeUrl::canonicalUrl($videoId),
        ];

        $process = new Process($command, null, ['HOME' => '/tmp']);
        $process->setTimeout((float) $timeout);
        $started = microtime(true);

        try {
            $process->run();
        } catch (Throwable $e) {
            $this->cleanupBase($base);
            $this->logFetchFailure(
                $videoId,
                $e instanceof ProcessTimedOutException ? 'timeout' : 'process_error',
                $process->getExitCode(),
                $process->getErrorOutput(),
            );

            return null;
        }

        if (! $process->isSuccessful()) {
            $exitCode = $process->getExitCode();
            $stderr = $process->getErrorOutput();
            $this->cleanupBase($base);
            $this->logFetchFailure($videoId, 'exit_nonzero', $exitCode, $stderr);

            return null;
        }

        $output = $base.'.mp4';
        clearstatcache(true, $output);
        $size = @filesize($output);

        if (! is_file($output) || $size === false || $size <= 0) {
            $this->cleanupBase($base);
            $this->logFetchFailure($videoId, 'missing_output', 0, $process->getErrorOutput());

            return null;
        }

        if ($size > $maxBytes) {
            $this->cleanupBase($base);
            $this->logFetchFailure($videoId, 'size_limit', 0, $process->getErrorOutput());

            return null;
        }

        $probe = $this->probe($output);

        if ($probe === null) {
            $this->cleanupBase($base);
            $this->logFetchFailure($videoId, 'probe_failed', 0, '');

            return null;
        }

        if ($probe['height'] <= 0
            || $probe['height'] > self::MAX_HEIGHT
            || $probe['duration_seconds'] > $this->maxDurationSeconds()
            || ! in_array($probe['codec'], [MediaCacheEntry::CODEC_AV1, MediaCacheEntry::CODEC_H264], true)) {
            $this->cleanupBase($base);
            $this->logFetchFailure($videoId, 'invalid_media', 0, '');

            return null;
        }

        $this->cleanupBase($base, $output);

        Log::info('youtube.cache.fetch', [
            'video_id' => $videoId,
            'engine' => 'yt-dlp',
            'seconds' => round(microtime(true) - $started, 2),
            'bytes' => (int) $size,
            'codec' => $probe['codec'],
        ]);

        return [
            'path' => $output,
            'size' => (int) $size,
            'codec' => $probe['codec'],
            'duration_seconds' => (int) $probe['duration_seconds'],
            'engine' => MediaCacheEntry::ENGINE_YTDLP,
        ];
    }

    /**
     * Copy and store an already published artifact when its probe is AV1.
     *
     * @return array{path:string,size:int,codec:string,duration_seconds:?int}|null
     */
    public function storeArtifact(string $videoId, string $sourcePath, string $engine = MediaCacheEntry::ENGINE_SIDECAR): ?array
    {
        if (! is_file($sourcePath)) {
            return null;
        }

        $probe = $this->probe($sourcePath);

        if ($probe === null
            || $probe['codec'] !== MediaCacheEntry::CODEC_AV1
            || $probe['height'] <= 0
            || $probe['height'] > self::MAX_HEIGHT
            || $probe['duration_seconds'] > $this->maxDurationSeconds()) {
            return null;
        }

        $dir = $this->cacheDir(true);

        if ($dir === null) {
            return null;
        }

        $tmp = $dir.'/.tmp-'.hash('sha256', $videoId).'-store-'.bin2hex(random_bytes(8));

        if (! @copy($sourcePath, $tmp)) {
            @unlink($tmp);

            return null;
        }

        @chmod($tmp, 0600);
        $stored = $this->store($videoId, $tmp, ['engine' => $engine]);

        if ($stored === null) {
            @unlink($tmp);
        }

        return $stored;
    }

    /**
     * Evict least-recently-played entries until quota and free-space targets are met.
     *
     * @return array{evicted:int,freed_bytes:int,total_bytes:int,protected:int,skipped:?string}
     */
    public function evict(): array
    {
        $lock = $this->acquireLock(0);

        if ($lock === null) {
            Log::warning('youtube.cache.evict_skipped', ['reason' => 'locked']);

            return [
                'evicted' => 0,
                'freed_bytes' => 0,
                'total_bytes' => (int) MediaCacheEntry::query()->sum('size_bytes'),
                'protected' => 0,
                'skipped' => 'locked',
            ];
        }

        try {
            return $this->evictLocked();
        } finally {
            $this->releaseLock($lock);
        }
    }

    /**
     * Evict and remove orphan .part/temp files.
     *
     * @return array{evicted:int,freed_bytes:int,total_bytes:int,protected:int,parts_removed:int,skipped:?string}
     */
    public function prune(): array
    {
        $lock = $this->acquireLock(10);

        if ($lock === null) {
            Log::warning('youtube.cache.prune_skipped', ['reason' => 'locked']);

            return [
                'evicted' => 0,
                'freed_bytes' => 0,
                'total_bytes' => (int) MediaCacheEntry::query()->sum('size_bytes'),
                'protected' => 0,
                'parts_removed' => 0,
                'skipped' => 'locked',
            ];
        }

        try {
            $result = $this->evictLocked();
            $result['parts_removed'] = $this->cleanupTempFilesLocked();

            return $result;
        } finally {
            $this->releaseLock($lock);
        }
    }

    /**
     * Remove orphan rows and files.
     *
     * @return array{rows_removed:int,files_removed:int,orphans_removed:int,parts_removed:int,skipped:?string}
     */
    public function reconcile(): array
    {
        $lock = $this->acquireLock(10);

        if ($lock === null) {
            Log::warning('youtube.cache.reconcile_skipped', ['reason' => 'locked']);

            return [
                'rows_removed' => 0,
                'files_removed' => 0,
                'orphans_removed' => 0,
                'parts_removed' => 0,
                'skipped' => 'locked',
            ];
        }

        try {
            $dir = $this->cacheDir(false);
            $rowsRemoved = 0;
            $filesRemoved = 0;
            $orphansRemoved = 0;
            $partsRemoved = 0;
            $validPaths = [];

            foreach (MediaCacheEntry::query()->get() as $entry) {
                $path = (string) $entry->file_path;
                $valid = false;

                if ($dir !== null && $this->isInsideCacheDir($path) && is_file($path)) {
                    clearstatcache(true, $path);
                    $size = @filesize($path);

                    if ($size !== false && (int) $size > 0 && (int) $size === (int) $entry->size_bytes) {
                        $realPath = realpath($path);

                        if ($realPath !== false) {
                            $valid = true;
                            $validPaths[$realPath] = true;
                        }
                    }
                }

                if ($valid) {
                    continue;
                }

                if ($dir !== null && $this->isInsideCacheDir($path) && is_file($path) && @unlink($path)) {
                    $filesRemoved++;
                }

                try {
                    $entry->delete();
                    $rowsRemoved++;
                } catch (Throwable $e) {
                    Log::warning('youtube.cache.reconcile_row_failed', ['video_id' => $entry->video_id]);
                }
            }

            if ($dir !== null) {
                $nowTs = now()->getTimestamp();
                $tempThreshold = max(300, (int) config('youtube.cache.min_age_seconds', 3600));

                foreach (scandir($dir) ?: [] as $name) {
                    if ($name === '.' || $name === '..') {
                        continue;
                    }

                    $path = $dir.'/'.$name;

                    if (! is_file($path) || is_link($path)) {
                        continue;
                    }

                    if (str_ends_with($name, '.part')) {
                        if (@unlink($path)) {
                            $partsRemoved++;
                        }

                        continue;
                    }

                    if (str_starts_with($name, '.tmp-')) {
                        $mtime = @filemtime($path);

                        if ($mtime === false || $mtime <= $nowTs - $tempThreshold) {
                            if (@unlink($path)) {
                                $partsRemoved++;
                            }
                        }

                        continue;
                    }

                    $realPath = realpath($path);

                    if ($realPath === false || ! isset($validPaths[$realPath])) {
                        if (@unlink($path)) {
                            $orphansRemoved++;
                        }
                    }
                }
            }

            $summary = [
                'rows_removed' => $rowsRemoved,
                'files_removed' => $filesRemoved,
                'orphans_removed' => $orphansRemoved,
                'parts_removed' => $partsRemoved,
                'skipped' => null,
            ];

            if ($rowsRemoved + $filesRemoved + $orphansRemoved + $partsRemoved > 0) {
                Log::info('youtube.cache.reconcile', [
                    'rows_removed' => $rowsRemoved,
                    'files_removed' => $filesRemoved,
                    'orphans_removed' => $orphansRemoved,
                    'parts_removed' => $partsRemoved,
                ]);
            }

            return $summary;
        } finally {
            $this->releaseLock($lock);
        }
    }

    /**
     * Remove every cache entry and file.
     */
    public function clear(): int
    {
        $lock = $this->acquireLock(10);

        if ($lock === null) {
            Log::warning('youtube.cache.clear_skipped', ['reason' => 'locked']);

            return 0;
        }

        try {
            $dir = $this->cacheDir(false);
            $filesRemoved = 0;

            if ($dir !== null) {
                foreach (scandir($dir) ?: [] as $name) {
                    if ($name === '.' || $name === '..') {
                        continue;
                    }

                    $path = $dir.'/'.$name;

                    if (is_file($path) && ! is_link($path) && @unlink($path)) {
                        $filesRemoved++;
                    }
                }
            }

            $rowsRemoved = (int) MediaCacheEntry::query()->delete();

            Log::info('youtube.cache.cleared', [
                'entries' => $rowsRemoved,
                'files' => $filesRemoved,
            ]);

            return $rowsRemoved;
        } finally {
            $this->releaseLock($lock);
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function stats(): array
    {
        $entries = (int) MediaCacheEntry::query()->count();
        $totalBytes = (int) MediaCacheEntry::query()->sum('size_bytes');
        $maxMb = max(1, (int) config('youtube.cache.max_mb', 102400));
        $maxBytes = $maxMb * self::BYTES_PER_MB;
        $lowWaterPercent = max(1, min(100, (int) config('youtube.cache.low_water_percent', 90)));
        $minFreeMb = max(0, (int) config('youtube.cache.min_free_mb', 15360));
        $minAgeSeconds = max(0, (int) config('youtube.cache.min_age_seconds', 3600));
        $dir = $this->cacheDir(false);
        $diskFree = $dir !== null ? @disk_free_space($dir) : false;

        return [
            'enabled' => $this->enabled(),
            'entries' => $entries,
            'total_bytes' => $totalBytes,
            'total_mb' => round($totalBytes / self::BYTES_PER_MB, 2),
            'max_bytes' => $maxBytes,
            'max_mb' => $maxMb,
            'low_water_percent' => $lowWaterPercent,
            'low_water_bytes' => (int) floor($maxBytes * $lowWaterPercent / 100),
            'min_free_mb' => $minFreeMb,
            'min_age_seconds' => $minAgeSeconds,
            'disk_free_bytes' => $diskFree === false ? null : (int) $diskFree,
            'disk_free_mb' => $diskFree === false ? null : round(((int) $diskFree) / self::BYTES_PER_MB, 2),
            'protected_playing' => count($this->playingVideoIds()),
        ];
    }

    /**
     * @return array{evicted:int,freed_bytes:int,total_bytes:int,protected:int,skipped:?string}
     */
    private function evictLocked(): array
    {
        $dir = $this->cacheDir(false);
        $totalBytes = (int) MediaCacheEntry::query()->sum('size_bytes');
        $maxMb = max(1, (int) config('youtube.cache.max_mb', 102400));
        $maxBytes = $maxMb * self::BYTES_PER_MB;
        $lowWaterPercent = max(1, min(100, (int) config('youtube.cache.low_water_percent', 90)));
        $targetBytes = (int) floor($maxBytes * $lowWaterPercent / 100);
        $minFreeMb = max(0, (int) config('youtube.cache.min_free_mb', 15360));
        $minFreeBytes = $minFreeMb * self::BYTES_PER_MB;
        $minAgeSeconds = max(0, (int) config('youtube.cache.min_age_seconds', 3600));
        $diskFree = $dir !== null ? @disk_free_space($dir) : false;
        $freeBytes = $diskFree === false ? null : (int) $diskFree;

        $overQuota = $totalBytes > $targetBytes;
        $lowDisk = $freeBytes !== null && $freeBytes < $minFreeBytes;

        if (! $overQuota && ! $lowDisk) {
            return [
                'evicted' => 0,
                'freed_bytes' => 0,
                'total_bytes' => $totalBytes,
                'protected' => 0,
                'skipped' => null,
            ];
        }

        $playing = $this->playingVideoIds();
        $cutoff = now()->subSeconds($minAgeSeconds);
        $evicted = 0;
        $freed = 0;
        $protectedCount = 0;

        $candidates = MediaCacheEntry::query()
            ->orderByRaw('CASE WHEN last_played_at IS NULL THEN 0 ELSE 1 END')
            ->orderBy('last_played_at')
            ->orderBy('created_at')
            ->get();

        foreach ($candidates as $entry) {
            if ($totalBytes <= $targetBytes && ($freeBytes === null || $freeBytes >= $minFreeBytes)) {
                break;
            }

            if (in_array((string) $entry->video_id, $playing, true)) {
                $protectedCount++;

                continue;
            }

            if ($minAgeSeconds > 0 && $entry->created_at !== null && $entry->created_at->greaterThan($cutoff)) {
                $protectedCount++;

                continue;
            }

            $size = (int) $entry->size_bytes;
            $path = (string) $entry->file_path;

            if ($dir !== null && $this->isInsideCacheDir($path) && is_file($path)) {
                if (! @unlink($path)) {
                    Log::warning('youtube.cache.evict_unlink_failed', ['video_id' => $entry->video_id]);
                    $protectedCount++;

                    continue;
                }
            }

            try {
                $entry->delete();
            } catch (Throwable $e) {
                Log::warning('youtube.cache.evict_delete_failed', ['video_id' => $entry->video_id]);

                continue;
            }

            $totalBytes = max(0, $totalBytes - $size);
            $freed += $size;
            $evicted++;

            if ($freeBytes !== null) {
                $freeBytes += $size;
            }
        }

        if ($totalBytes > $targetBytes || ($freeBytes !== null && $freeBytes < $minFreeBytes)) {
            Log::warning('youtube.cache.evict_incomplete', [
                'reason' => 'all_protected_or_failed',
                'evicted' => $evicted,
                'total_bytes' => $totalBytes,
                'target_bytes' => $targetBytes,
                'disk_free_bytes' => $freeBytes,
                'min_free_bytes' => $minFreeBytes,
                'protected' => $protectedCount,
            ]);
        }

        return [
            'evicted' => $evicted,
            'freed_bytes' => $freed,
            'total_bytes' => $totalBytes,
            'protected' => $protectedCount,
            'skipped' => null,
        ];
    }

    private function cleanupTempFilesLocked(): int
    {
        $dir = $this->cacheDir(false);

        if ($dir === null) {
            return 0;
        }

        $nowTs = now()->getTimestamp();
        $tempThreshold = max(300, (int) config('youtube.cache.min_age_seconds', 3600));
        $removed = 0;

        foreach (scandir($dir) ?: [] as $name) {
            if ($name === '.' || $name === '..') {
                continue;
            }

            $path = $dir.'/'.$name;

            if (! is_file($path) || is_link($path)) {
                continue;
            }

            if (str_ends_with($name, '.part')) {
                if (@unlink($path)) {
                    $removed++;
                }

                continue;
            }

            if (str_starts_with($name, '.tmp-')) {
                $mtime = @filemtime($path);

                if ($mtime === false || $mtime <= $nowTs - $tempThreshold) {
                    if (@unlink($path)) {
                        $removed++;
                    }
                }
            }
        }

        return $removed;
    }

    /**
     * @return array{path:string,size:int}|null
     */
    private function validEntryFile(MediaCacheEntry $entry): ?array
    {
        $path = (string) $entry->file_path;

        if (! $this->isInsideCacheDir($path) || ! is_file($path)) {
            $this->deleteEntryRow($entry);

            return null;
        }

        clearstatcache(true, $path);
        $size = @filesize($path);

        if ($size === false || $size <= 0 || (int) $size !== (int) $entry->size_bytes) {
            if ($this->isInsideCacheDir($path)) {
                @unlink($path);
            }

            $this->deleteEntryRow($entry);

            return null;
        }

        return ['path' => $path, 'size' => (int) $size];
    }

    private function deleteEntryRow(MediaCacheEntry $entry): void
    {
        try {
            $entry->delete();
        } catch (Throwable $e) {
            Log::warning('youtube.cache.cleanup_failed', ['video_id' => $entry->video_id]);
        }
    }

    /**
     * @return array{path:string,size:int,codec:string,duration_seconds:?int}
     */
    private function artifactForEntry(MediaCacheEntry $entry, string $path, int $size): array
    {
        return [
            'path' => $path,
            'size' => $size,
            'codec' => (string) $entry->codec,
            'duration_seconds' => $entry->duration_seconds === null ? null : (int) $entry->duration_seconds,
        ];
    }

    /**
     * @return array<int, string>
     */
    private function playingVideoIds(): array
    {
        try {
            $ids = DB::table('playback_states')
                ->join('queue_items', 'queue_items.id', '=', 'playback_states.current_item_id')
                ->where('playback_states.status', 'playing')
                ->whereNotNull('queue_items.youtube_video_id')
                ->pluck('queue_items.youtube_video_id')
                ->all();
        } catch (Throwable $e) {
            return [];
        }

        return array_values(array_unique(array_map('strval', $ids)));
    }

    private function cacheDir(bool $create): ?string
    {
        $configured = trim((string) config('youtube.cache.dir', ''));

        if ($configured === '') {
            $configured = storage_path('app/youtube-cache');
        }

        $dir = rtrim($configured, '/');

        if ($dir === '') {
            $dir = storage_path('app/youtube-cache');
        }

        if (is_link($dir)) {
            return null;
        }

        if (! is_dir($dir)) {
            if (! $create) {
                return null;
            }

            if (! @mkdir($dir, 0700, true) && ! is_dir($dir)) {
                return null;
            }

            @chmod($dir, 0700);
        }

        if (! is_dir($dir) || ! is_writable($dir)) {
            return null;
        }

        return $dir;
    }

    private function isInsideCacheDir(string $path): bool
    {
        $dir = $this->cacheDir(false);

        if ($dir === null) {
            return false;
        }

        $realDir = realpath($dir);
        $realPath = realpath($path);

        if ($realDir === false || $realPath === false) {
            return false;
        }

        return ! is_link($path) && dirname($realPath) === $realDir;
    }

    private function maxBytes(): int
    {
        return max(1, (int) config('youtube.ytdlp.max_mb', 192)) * self::BYTES_PER_MB;
    }

    private function maxDurationSeconds(): int
    {
        return max(1, (int) config('youtube.mux.duration_seconds', 900));
    }

    private function cleanupBase(string $base, ?string $keep = null): void
    {
        foreach (glob($base.'*') ?: [] as $path) {
            if (is_file($path) && $path !== $keep) {
                @unlink($path);
            }
        }
    }

    private function logFetchFailure(string $videoId, string $reason, ?int $exitCode, string $stderr): void
    {
        Log::warning('youtube.cache.fetch_failed', [
            'video_id' => $videoId,
            'engine' => 'yt-dlp',
            'reason' => $reason,
            'exit_code' => $exitCode,
            'stderr' => mb_substr(trim($stderr), 0, 500),
        ]);
    }

    private function acquireLock(int $waitSeconds): ?Lock
    {
        try {
            $lock = Cache::lock(self::LOCK_NAME, self::LOCK_SECONDS);

            if ($waitSeconds > 0) {
                $lock->block($waitSeconds);

                return $lock;
            }

            return $lock->get() ? $lock : null;
        } catch (Throwable $e) {
            return null;
        }
    }

    private function releaseLock(Lock $lock): void
    {
        try {
            $lock->release();
        } catch (Throwable) {
        }
    }
}
