<?php

namespace App\Services\YouTube;

use App\Exceptions\ApiException;
use App\Support\YouTubeUrl;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use RuntimeException;
use Symfony\Component\Process\Exception\ProcessTimedOutException;
use Symfony\Component\Process\Process;
use Throwable;

class PlaybackSourceMuxer
{
    private const CHUNK_BYTES = 65536;

    private const DOWNLOAD_CHUNK_BYTES = 4194304;

    private const MIME_TYPE = 'video/mp4';

    private const MIN_STALE_TEMP_SECONDS = 300;

    private const MAX_CONCURRENCY = 4;

    /**
     * Ensure a local MP4 artifact exists for the video and return its metadata.
     *
     * @param  array{mode?:string,stream_url?:string,mime_type?:string,video?:array{url?:string},audio?:array{url?:string}}  $source
     * @return array{path:string,expires_at:Carbon,size:int}
     */
    public function ensure(string $videoId, array $source, \DateTimeInterface $expiresAt): array
    {
        $expires = Carbon::instance($expiresAt)->timezone(config('app.timezone', 'Asia/Jakarta'));

        if ($expires->getTimestamp() <= now()->getTimestamp()) {
            throw $this->unavailable();
        }

        $mode = $source['mode'] ?? 'muxed';
        $this->validateSource($mode, $source);

        $dir = $this->artifactDir(true);
        $hash = hash('sha256', $videoId);
        $finalPath = $dir.'/'.$hash.'.mp4';
        $metaPath = $dir.'/'.$hash.'.json';

        $slot = $this->acquireSlot($dir);

        if ($slot === null) {
            throw $this->unavailable();
        }

        $temps = [];

        try {
            $limits = $this->limits();
            $this->cleanup($dir, $limits);

            $existing = $this->readArtifact($videoId, $dir, $hash);

            if ($existing !== null) {
                return $existing;
            }

            $existingUsage = $this->directoryBytes($dir);

            if ($existingUsage >= $limits['disk_bytes']) {
                throw $this->unavailable();
            }

            try {
                $inputPaths = [];
                $downloadedBytes = 0;

                if ($mode === 'adaptive') {
                    foreach (['video', 'audio'] as $key) {
                        $url = (string) $source[$key]['url'];
                        $tmp = $this->tempPath($dir, $hash, $key);
                        $temps[] = $tmp;
                        $downloadedBytes += $this->download(
                            $url,
                            $tmp,
                            $limits,
                            $existingUsage + $downloadedBytes,
                        );
                        $inputPaths[] = $tmp;
                    }
                } else {
                    $url = (string) $source['stream_url'];
                    $tmp = $this->tempPath($dir, $hash, 'source');
                    $temps[] = $tmp;
                    $downloadedBytes += $this->download($url, $tmp, $limits, $existingUsage);
                    $inputPaths[] = $tmp;
                }

                $outputTmp = $this->tempPath($dir, $hash, 'out', '.mp4');
                $temps[] = $outputTmp;

                $this->runFfmpeg(
                    $mode,
                    $inputPaths,
                    $outputTmp,
                    $limits,
                    $existingUsage + $downloadedBytes,
                );

                clearstatcache(true, $outputTmp);
                $outputSize = @filesize($outputTmp);

                if (! is_file($outputTmp) || $outputSize === false || $outputSize <= 0) {
                    throw $this->unavailable();
                }

                if ($outputSize > $limits['output_bytes']) {
                    throw $this->unavailable();
                }

                if ($existingUsage + $downloadedBytes + $outputSize > $limits['disk_bytes']) {
                    throw $this->unavailable();
                }

                if (! @rename($outputTmp, $finalPath)) {
                    throw $this->unavailable();
                }

                @chmod($finalPath, 0600);

                try {
                    $this->writeMeta($metaPath, $videoId, $expires, $outputSize);
                } catch (Throwable) {
                    @unlink($finalPath);
                    throw $this->unavailable();
                }

                return [
                    'path' => $finalPath,
                    'expires_at' => $expires,
                    'size' => (int) $outputSize,
                ];
            } catch (ApiException) {
                foreach ($temps as $temp) {
                    if (is_file($temp)) {
                        @unlink($temp);
                    }
                }

                $temps = [];

                return $this->runYtdlp($videoId, $expires, $dir, $hash, $limits);
            }
        } finally {
            foreach ($temps as $temp) {
                if (is_file($temp)) {
                    @unlink($temp);
                }
            }

            $this->releaseSlot($slot);
        }
    }

    /**
     * Ensure a local MP4 artifact exists through the yt-dlp fallback pipeline.
     *
     * @return array{path:string,expires_at:Carbon,size:int}
     */
    public function ensureViaYtdlp(string $videoId, \DateTimeInterface $expiresAt): array
    {
        if (YouTubeUrl::validId($videoId) === null) {
            throw $this->unavailable();
        }

        $expires = Carbon::instance($expiresAt)->timezone(config('app.timezone', 'Asia/Jakarta'));

        if ($expires->getTimestamp() <= now()->getTimestamp()) {
            throw $this->unavailable();
        }

        $dir = $this->artifactDir(true);
        $hash = hash('sha256', $videoId);
        $slot = $this->acquireSlot($dir);

        if ($slot === null) {
            throw $this->unavailable();
        }

        try {
            $limits = $this->limits();
            $this->cleanup($dir, $limits);

            $existing = $this->readArtifact($videoId, $dir, $hash);

            if ($existing !== null) {
                return $existing;
            }

            return $this->runYtdlp($videoId, $expires, $dir, $hash, $limits);
        } finally {
            $this->releaseSlot($slot);
        }
    }

    /**
     * Publish a prepared MP4 as a short-lived mux artifact without touching cache.
     *
     * @return array{path:string,expires_at:Carbon,size:int}
     */
    public function publish(string $videoId, string $sourcePath, \DateTimeInterface $expiresAt): array
    {
        if (YouTubeUrl::validId($videoId) === null) {
            throw $this->unavailable();
        }

        $expires = Carbon::instance($expiresAt)->timezone(config('app.timezone', 'Asia/Jakarta'));

        if ($expires->getTimestamp() <= now()->getTimestamp()) {
            throw $this->unavailable();
        }

        if (! is_file($sourcePath) || is_link($sourcePath)) {
            throw $this->unavailable();
        }

        clearstatcache(true, $sourcePath);
        $size = @filesize($sourcePath);

        if ($size === false || $size <= 0) {
            throw $this->unavailable();
        }

        $dir = $this->artifactDir(true);
        $hash = hash('sha256', $videoId);
        $slot = $this->acquireSlot($dir);

        if ($slot === null) {
            throw $this->unavailable();
        }

        try {
            $limits = $this->limits();
            $this->cleanup($dir, $limits);

            $existing = $this->readArtifact($videoId, $dir, $hash);

            if ($existing !== null) {
                return $existing;
            }

            if ($size > $limits['output_bytes'] || $this->directoryBytes($dir) + $size > $limits['disk_bytes']) {
                throw $this->unavailable();
            }

            $finalPath = $dir.'/'.$hash.'.mp4';
            $metaPath = $dir.'/'.$hash.'.json';
            $tmp = $this->tempPath($dir, $hash, 'publish', '.mp4');

            if (! @copy($sourcePath, $tmp)) {
                @unlink($tmp);
                throw $this->unavailable();
            }

            @chmod($tmp, 0600);
            clearstatcache(true, $tmp);
            $written = @filesize($tmp);

            if ($written === false || (int) $written !== (int) $size) {
                @unlink($tmp);
                throw $this->unavailable();
            }

            if (! @rename($tmp, $finalPath)) {
                @unlink($tmp);
                throw $this->unavailable();
            }

            @chmod($finalPath, 0600);

            try {
                $this->writeMeta($metaPath, $videoId, $expires, (int) $size);
            } catch (Throwable) {
                @unlink($finalPath);
                throw $this->unavailable();
            }

            return [
                'path' => $finalPath,
                'expires_at' => $expires,
                'size' => (int) $size,
            ];
        } finally {
            $this->releaseSlot($slot);
        }
    }

    /**
     * Return a published artifact only while its provider expiry is still valid.
     *
     * @return array{path:string,expires_at:Carbon,size:int}|null
     */
    public function find(string $videoId): ?array
    {
        $dir = $this->artifactDir(false);

        if ($dir === null) {
            return null;
        }

        return $this->readArtifact($videoId, $dir, hash('sha256', $videoId));
    }

    public function validateProviderUrl(string $url): void
    {
        if ($url === '' || preg_match('/[\x00-\x20\x7f]/', $url)) {
            throw $this->unavailable();
        }

        $parts = parse_url($url);

        if (! is_array($parts)) {
            throw $this->unavailable();
        }

        $scheme = strtolower((string) ($parts['scheme'] ?? ''));

        if ($scheme !== 'https') {
            throw $this->unavailable();
        }

        if (isset($parts['user']) || isset($parts['pass'])) {
            throw $this->unavailable();
        }

        if (isset($parts['port']) && (int) $parts['port'] !== 443) {
            throw $this->unavailable();
        }

        $host = strtolower((string) ($parts['host'] ?? ''));

        if ($host === '' || ! str_ends_with($host, '.googlevideo.com')) {
            throw $this->unavailable();
        }

        if (! preg_match('/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/', $host) || str_contains($host, '..')) {
            throw $this->unavailable();
        }
    }

    /**
     * @param  array<string, mixed>  $source
     */
    private function validateSource(string $mode, array $source): void
    {
        if ($mode === 'adaptive') {
            $video = $source['video'] ?? null;
            $audio = $source['audio'] ?? null;

            if (! is_array($video) || ! is_array($audio)
                || ! is_string($video['url'] ?? null) || ! is_string($audio['url'] ?? null)) {
                throw $this->unavailable();
            }

            $this->validateProviderUrl($video['url']);
            $this->validateProviderUrl($audio['url']);

            return;
        }

        if ($mode !== 'muxed' || ! is_string($source['stream_url'] ?? null)) {
            throw $this->unavailable();
        }

        $this->validateProviderUrl($source['stream_url']);
    }

    /**
     * @return array{duration_seconds:int,source_bytes:int,output_bytes:int,disk_bytes:int,download_timeout:int,process_timeout:int,concurrency:int}
     */
    private function limits(): array
    {
        $megabytes = static function (string $key, int $default): int {
            return max(1, (int) config('youtube.mux.'.$key, $default)) * 1024 * 1024;
        };

        return [
            'duration_seconds' => max(1, (int) config('youtube.mux.duration_seconds', 900)),
            'source_bytes' => $megabytes('source_mb', 96),
            'output_bytes' => $megabytes('output_mb', 192),
            'disk_bytes' => $megabytes('disk_mb', 512),
            'download_timeout' => max(1, (int) config('youtube.mux.download_timeout', 45)),
            'process_timeout' => max(1, (int) config('youtube.mux.process_timeout', 90)),
            'concurrency' => max(1, min(self::MAX_CONCURRENCY, (int) config('youtube.mux.concurrency', 1))),
        ];
    }

    private function artifactDir(bool $create): ?string
    {
        $dir = rtrim((string) config('youtube.mux_dir', storage_path('app/youtube-mux')), '/');

        if ($dir === '') {
            $dir = storage_path('app/youtube-mux');
        }

        if (is_link($dir)) {
            throw $this->unavailable();
        }

        if (! is_dir($dir)) {
            if (! $create) {
                return null;
            }

            if (! @mkdir($dir, 0700, true) && ! is_dir($dir)) {
                throw $this->unavailable();
            }

            @chmod($dir, 0700);
        }

        if (! is_dir($dir) || ! is_writable($dir)) {
            if ($create) {
                throw $this->unavailable();
            }

            return null;
        }

        return $dir;
    }

    /**
     * @return array{handle:resource,path:string}|null
     */
    private function acquireSlot(string $dir): ?array
    {
        $concurrency = max(1, min(self::MAX_CONCURRENCY, (int) config('youtube.mux.concurrency', 1)));

        for ($index = 0; $index < $concurrency; $index++) {
            $path = $dir.'/slot-'.$index.'.lock';
            $handle = @fopen($path, 'c');

            if ($handle === false) {
                continue;
            }

            @chmod($path, 0600);

            if (@flock($handle, LOCK_EX | LOCK_NB)) {
                return ['handle' => $handle, 'path' => $path];
            }

            @fclose($handle);
        }

        return null;
    }

    /**
     * @param  array{handle:resource,path:string}  $slot
     */
    private function releaseSlot(array $slot): void
    {
        @flock($slot['handle'], LOCK_UN);
        @fclose($slot['handle']);
    }

    private function tempPath(string $dir, string $hash, string $kind, string $suffix = ''): string
    {
        return $dir.'/.tmp-'.$hash.'-'.$kind.'-'.bin2hex(random_bytes(8)).$suffix;
    }

    /**
     * @param  array{duration_seconds:int,source_bytes:int,output_bytes:int,disk_bytes:int,download_timeout:int,process_timeout:int,concurrency:int}  $limits
     */
    private function download(string $url, string $target, array $limits, int $usedBytes): int
    {
        $declaredLength = $this->declaredLength($url);

        if ($declaredLength !== null
            && ($declaredLength > $limits['source_bytes']
                || $usedBytes + $declaredLength > $limits['disk_bytes'])) {
            throw $this->unavailable();
        }

        $body = null;
        $out = @fopen($target, 'wb');

        if ($out === false) {
            throw $this->unavailable();
        }

        @chmod($target, 0600);

        $deadline = microtime(true) + $limits['download_timeout'];
        $written = 0;
        $cpn = bin2hex(random_bytes(8));

        try {
            while (true) {
                $remaining = $deadline - microtime(true);

                if ($remaining <= 0) {
                    throw $this->unavailable();
                }

                $requestUrl = $url;
                $requested = null;

                if ($declaredLength !== null) {
                    $start = $written;
                    $end = min($declaredLength - 1, $start + self::DOWNLOAD_CHUNK_BYTES - 1);
                    $requested = $end - $start + 1;
                    $requestUrl = $url.(str_contains($url, '?') ? '&' : '?')
                        .'cpn='.$cpn.'&range='.$start.'-'.$end;
                }

                $response = Http::withOptions([
                    'stream' => true,
                    'allow_redirects' => false,
                    'http_errors' => false,
                    'timeout' => $remaining,
                    'connect_timeout' => min(10.0, $remaining),
                ])->get($requestUrl);

                if (! in_array($response->status(), [200, 206], true)) {
                    throw $this->unavailable();
                }

                $contentLength = trim($response->header('Content-Length'));

                if ($contentLength !== '' && ctype_digit($contentLength)) {
                    $declared = (int) $contentLength;

                    if ($declared > $limits['source_bytes']
                        || $usedBytes + $written + $declared > $limits['disk_bytes']) {
                        throw $this->unavailable();
                    }
                }

                $body = $response->toPsrResponse()->getBody();
                $read = 0;

                while (! $body->eof()) {
                    if (microtime(true) > $deadline) {
                        throw $this->unavailable();
                    }

                    $chunk = $body->read(self::CHUNK_BYTES);

                    if ($chunk === '') {
                        if ($body->eof()) {
                            break;
                        }

                        continue;
                    }

                    $read += strlen($chunk);
                    $written += strlen($chunk);

                    if ($written > $limits['source_bytes']) {
                        throw $this->unavailable();
                    }

                    if ($usedBytes + $written > $limits['disk_bytes']) {
                        throw $this->unavailable();
                    }

                    if (@fwrite($out, $chunk) === false) {
                        throw $this->unavailable();
                    }
                }

                try {
                    $body->close();
                } catch (Throwable) {
                }

                $body = null;

                if ($read === 0) {
                    throw $this->unavailable();
                }

                if ($declaredLength === null || $written === $declaredLength) {
                    break;
                }

                if ($written > $declaredLength || ($requested !== null && $read < $requested)) {
                    throw $this->unavailable();
                }
            }

            if ($written === 0 || ($declaredLength !== null && $written !== $declaredLength)) {
                throw $this->unavailable();
            }

            return $written;
        } catch (ApiException $e) {
            throw $e;
        } catch (Throwable) {
            throw $this->unavailable();
        } finally {
            if (is_resource($out)) {
                @fclose($out);
            }

            if ($body !== null) {
                try {
                    $body->close();
                } catch (Throwable) {
                }
            }
        }
    }

    private function declaredLength(string $url): ?int
    {
        $query = parse_url($url, PHP_URL_QUERY);

        if (! is_string($query) || $query === '') {
            return null;
        }

        parse_str($query, $params);
        $clen = $params['clen'] ?? null;

        if (! is_string($clen) || ! ctype_digit($clen) || (int) $clen <= 0) {
            return null;
        }

        return (int) $clen;
    }

    /**
     * @param  array<int, string>  $inputs
     * @param  array{duration_seconds:int,source_bytes:int,output_bytes:int,disk_bytes:int,download_timeout:int,process_timeout:int,concurrency:int}  $limits
     */
    private function runFfmpeg(string $mode, array $inputs, string $output, array $limits, int $usedBytes): void
    {
        $ffmpeg = trim((string) config('youtube.ffmpeg_path', '/usr/bin/ffmpeg'));

        if ($ffmpeg === '' || ! is_executable($ffmpeg)) {
            throw $this->unavailable();
        }

        $command = [$ffmpeg, '-nostdin', '-hide_banner', '-loglevel', 'error', '-y'];

        foreach ($inputs as $input) {
            $command[] = '-i';
            $command[] = $input;
        }

        if ($mode === 'adaptive') {
            $command[] = '-map';
            $command[] = '0:v:0';
            $command[] = '-map';
            $command[] = '1:a:0';
        }

        $command = array_merge($command, [
            '-c', 'copy',
            '-movflags', '+faststart',
            '-t', (string) ($limits['duration_seconds'] + 1),
            '-progress', 'pipe:1',
            $output,
        ]);

        $process = new Process($command);
        $process->setTimeout(null);

        try {
            $process->start();
        } catch (Throwable) {
            throw $this->unavailable();
        }

        $started = microtime(true);

        while ($process->isRunning()) {
            if (microtime(true) - $started > $limits['process_timeout']) {
                $this->stopProcess($process);
                throw $this->unavailable();
            }

            clearstatcache(true, $output);
            $size = @filesize($output);

            if ($size !== false) {
                if ($size > $limits['output_bytes']
                    || $usedBytes + (int) $size > $limits['disk_bytes']) {
                    $this->stopProcess($process);
                    throw $this->unavailable();
                }
            }

            usleep(50000);
        }

        if (! $process->isSuccessful()) {
            throw $this->unavailable();
        }

        if (preg_match_all('/^out_time_us=(\d+)\r?$/m', $process->getOutput(), $matches)) {
            $longest = 0;

            foreach ($matches[1] as $value) {
                $longest = max($longest, (int) $value);
            }

            if ($longest > $limits['duration_seconds'] * 1_000_000) {
                throw $this->unavailable();
            }
        }
    }

    private function stopProcess(Process $process): void
    {
        try {
            $process->stop(0.2);
        } catch (Throwable) {
        }
    }

    /**
     * @param  array{duration_seconds:int,source_bytes:int,output_bytes:int,disk_bytes:int,download_timeout:int,process_timeout:int,concurrency:int}  $limits
     * @return array{path:string,expires_at:Carbon,size:int}
     */
    private function runYtdlp(string $videoId, Carbon $expiresAt, string $dir, string $hash, array $limits): array
    {
        if (! config('youtube.ytdlp.enabled', false)) {
            throw $this->unavailable();
        }

        $binary = trim((string) config('youtube.ytdlp.path', '/usr/local/bin/yt-dlp'));
        $ffmpeg = trim((string) config('youtube.ffmpeg_path', '/usr/bin/ffmpeg'));

        if ($binary === '' || ! is_executable($binary)) {
            $this->logYtdlpFailure($videoId, 'binary_missing', null, '');
            throw $this->unavailable();
        }

        if ($ffmpeg === '' || ! is_executable($ffmpeg)) {
            $this->logYtdlpFailure($videoId, 'ffmpeg_missing', null, '');
            throw $this->unavailable();
        }

        $existingUsage = $this->directoryBytes($dir);

        if ($existingUsage >= $limits['disk_bytes']) {
            $this->logYtdlpFailure($videoId, 'disk_budget', null, '');
            throw $this->unavailable();
        }

        $maxBytes = max(1, (int) config('youtube.ytdlp.max_mb', 192)) * 1024 * 1024;
        $timeout = max(1, (int) config('youtube.ytdlp.timeout', 150));
        $format = trim((string) config(
            'youtube.ytdlp.format',
            'bv*[ext=mp4][height<=720]+ba[ext=m4a]/b[ext=mp4][height<=720]',
        ));

        if ($format === '') {
            $format = 'bv*[ext=mp4][height<=720]+ba[ext=m4a]/b[ext=mp4][height<=720]';
        }

        $base = $dir.'/.tmp-'.$hash.'-ytdlp-'.bin2hex(random_bytes(8));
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
            '--match-filter', 'duration <= '.$limits['duration_seconds'],
            '-f', $format,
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
            $this->cleanupYtdlp($base);
            $this->logYtdlpFailure(
                $videoId,
                $e instanceof ProcessTimedOutException ? 'timeout' : 'process_error',
                $process->getExitCode(),
                $process->getErrorOutput(),
            );

            throw $this->unavailable();
        }

        if (! $process->isSuccessful()) {
            $exitCode = $process->getExitCode();
            $stderr = $process->getErrorOutput();
            $this->cleanupYtdlp($base);
            $this->logYtdlpFailure($videoId, 'exit_nonzero', $exitCode, $stderr);

            throw $this->unavailable();
        }

        $output = $base.'.mp4';
        clearstatcache(true, $output);
        $size = @filesize($output);

        if (! is_file($output) || $size === false || $size <= 0) {
            $this->cleanupYtdlp($base);
            $this->logYtdlpFailure($videoId, 'missing_output', 0, $process->getErrorOutput());

            throw $this->unavailable();
        }

        if ($size > $maxBytes || $existingUsage + $size > $limits['disk_bytes']) {
            $this->cleanupYtdlp($base);
            $this->logYtdlpFailure($videoId, 'size_limit', 0, $process->getErrorOutput());

            throw $this->unavailable();
        }

        $finalPath = $dir.'/'.$hash.'.mp4';
        $metaPath = $dir.'/'.$hash.'.json';

        if (! @rename($output, $finalPath)) {
            $this->cleanupYtdlp($base);
            $this->logYtdlpFailure($videoId, 'publish_failed', 0, $process->getErrorOutput());

            throw $this->unavailable();
        }

        @chmod($finalPath, 0600);
        $this->cleanupYtdlp($base);

        try {
            $this->writeMeta($metaPath, $videoId, $expiresAt, (int) $size);
        } catch (Throwable) {
            @unlink($finalPath);
            $this->logYtdlpFailure($videoId, 'meta_failed', 0, '');

            throw $this->unavailable();
        }

        Log::info('youtube.ytdlp', [
            'video_id' => $videoId,
            'engine' => 'yt-dlp',
            'seconds' => round(microtime(true) - $started, 2),
            'bytes' => (int) $size,
        ]);

        return [
            'path' => $finalPath,
            'expires_at' => $expiresAt,
            'size' => (int) $size,
        ];
    }

    private function cleanupYtdlp(string $base): void
    {
        foreach (glob($base.'*') ?: [] as $path) {
            if (is_file($path)) {
                @unlink($path);
            }
        }
    }

    private function logYtdlpFailure(string $videoId, string $reason, ?int $exitCode, string $stderr): void
    {
        Log::warning('youtube.ytdlp.failed', [
            'video_id' => $videoId,
            'engine' => 'yt-dlp',
            'reason' => $reason,
            'exit_code' => $exitCode,
            'stderr' => mb_substr(trim($stderr), 0, 500),
        ]);
    }

    /**
     * @param  array{duration_seconds:int,source_bytes:int,output_bytes:int,disk_bytes:int,download_timeout:int,process_timeout:int,concurrency:int}  $limits
     */
    private function cleanup(string $dir, array $limits): void
    {
        $entries = @scandir($dir);

        if ($entries === false) {
            return;
        }

        $now = time();
        $staleBefore = $now - max(
            self::MIN_STALE_TEMP_SECONDS,
            $limits['download_timeout'] * 2 + $limits['process_timeout'] + 60,
        );

        foreach ($entries as $entry) {
            if ($entry === '.' || $entry === '..' || str_starts_with($entry, 'slot-')) {
                continue;
            }

            $path = $dir.'/'.$entry;

            if (! is_file($path)) {
                continue;
            }

            if (str_starts_with($entry, '.tmp-')) {
                $mtime = @filemtime($path);

                if ($mtime === false || $mtime <= $staleBefore) {
                    @unlink($path);
                }

                continue;
            }

            if (str_ends_with($entry, '.json')) {
                $raw = @file_get_contents($path);
                $meta = is_string($raw) ? json_decode($raw, true) : null;
                $expiresRaw = is_array($meta) ? ($meta['expires_at'] ?? null) : null;
                $valid = false;

                if (is_string($expiresRaw)) {
                    try {
                        $valid = Carbon::parse($expiresRaw)->getTimestamp() > now()->getTimestamp();
                    } catch (Throwable) {
                        $valid = false;
                    }
                }

                $mp4 = substr($path, 0, -5).'.mp4';

                if (! $valid || ! is_file($mp4)) {
                    @unlink($path);

                    if (is_file($mp4)) {
                        @unlink($mp4);
                    }
                }

                continue;
            }

            if (str_ends_with($entry, '.mp4')) {
                $meta = substr($path, 0, -4).'.json';

                if (! is_file($meta)) {
                    @unlink($path);
                }
            }
        }
    }

    /**
     * @return array{path:string,expires_at:Carbon,size:int}|null
     */
    private function readArtifact(string $videoId, string $dir, string $hash): ?array
    {
        $finalPath = $dir.'/'.$hash.'.mp4';
        $metaPath = $dir.'/'.$hash.'.json';
        $hasMeta = is_file($metaPath);
        $hasMp4 = is_file($finalPath);

        if (! $hasMeta || ! $hasMp4) {
            if ($hasMeta) {
                @unlink($metaPath);
            }

            if ($hasMp4 && ! $hasMeta) {
                @unlink($finalPath);
            }

            return null;
        }

        $raw = @file_get_contents($metaPath);
        $meta = is_string($raw) ? json_decode($raw, true) : null;

        if (! is_array($meta) || ($meta['video_id'] ?? null) !== $videoId || ! isset($meta['expires_at'])) {
            @unlink($metaPath);
            @unlink($finalPath);

            return null;
        }

        try {
            $expiresAt = Carbon::parse((string) $meta['expires_at'])->timezone(config('app.timezone', 'Asia/Jakarta'));
        } catch (Throwable) {
            @unlink($metaPath);
            @unlink($finalPath);

            return null;
        }

        if ($expiresAt->getTimestamp() <= now()->getTimestamp()) {
            @unlink($metaPath);
            @unlink($finalPath);

            return null;
        }

        clearstatcache(true, $finalPath);
        $size = @filesize($finalPath);

        if ($size === false || $size <= 0) {
            @unlink($metaPath);
            @unlink($finalPath);

            return null;
        }

        return [
            'path' => $finalPath,
            'expires_at' => $expiresAt,
            'size' => (int) $size,
        ];
    }

    private function writeMeta(string $metaPath, string $videoId, Carbon $expiresAt, int $size): void
    {
        $timezone = (string) config('app.timezone', 'Asia/Jakarta');
        $payload = json_encode([
            'video_id' => $videoId,
            'mime_type' => self::MIME_TYPE,
            'size' => $size,
            'expires_at' => $expiresAt->copy()->timezone($timezone)->toIso8601String(),
            'created_at' => now()->timezone($timezone)->toIso8601String(),
        ], JSON_UNESCAPED_SLASHES);

        if (! is_string($payload)) {
            throw new RuntimeException('Unable to encode source metadata.');
        }

        $tmp = dirname($metaPath).'/.tmp-'.bin2hex(random_bytes(8)).'-meta.json';

        if (@file_put_contents($tmp, $payload, LOCK_EX) === false) {
            @unlink($tmp);
            throw new RuntimeException('Unable to write source metadata.');
        }

        @chmod($tmp, 0600);

        if (! @rename($tmp, $metaPath)) {
            @unlink($tmp);
            throw new RuntimeException('Unable to publish source metadata.');
        }
    }

    private function directoryBytes(string $dir): int
    {
        $entries = @scandir($dir);

        if ($entries === false) {
            return 0;
        }

        $total = 0;

        foreach ($entries as $entry) {
            if ($entry === '.' || $entry === '..') {
                continue;
            }

            $path = $dir.'/'.$entry;

            if (! is_file($path)) {
                continue;
            }

            clearstatcache(true, $path);
            $size = @filesize($path);

            if ($size !== false) {
                $total += (int) $size;
            }
        }

        return $total;
    }

    private function unavailable(): ApiException
    {
        return new ApiException('stream_unavailable', 'Sumber playback tidak tersedia.', 503);
    }
}
