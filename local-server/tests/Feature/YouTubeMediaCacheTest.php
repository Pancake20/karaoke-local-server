<?php

namespace Tests\Feature;

use App\Models\Device;
use App\Models\MediaCacheEntry;
use App\Models\PlaybackState;
use App\Models\QueueItem;
use App\Services\YouTube\MediaCache;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Tests\TestCase;

class YouTubeMediaCacheTest extends TestCase
{
    private const AV1_FORMAT = 'bv*[vcodec^=av01][ext=mp4][height<=720]+ba[ext=m4a]/bv*[ext=mp4][height<=720]+ba[ext=m4a]/b[ext=mp4][height<=720]';

    /** @var array<int, string> */
    private array $tempFiles = [];

    /** @var array<int, string> */
    private array $tempDirs = [];

    protected function tearDown(): void
    {
        Carbon::setTestNow();

        foreach ($this->tempFiles as $file) {
            if (is_file($file) || is_link($file)) {
                @unlink($file);
            }
        }

        foreach ($this->tempDirs as $dir) {
            $this->removeDirectory($dir);
        }

        parent::tearDown();
    }

    public function test_cache_miss_stores_av1_and_hit_serves_without_sidecar_or_ytdlp(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-18 10:00:00'));

        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $this->enableCache(['youtube.cache.signed_url_ttl_seconds' => 600]);
        $dir = $this->configureCacheDir();
        $this->configureMuxDir();
        $this->fakeFfmpeg('UNUSED-LEGACY-FFMPEG');
        $argsLog = $this->tempFile('ytdlp-args', '.log');
        $bytes = 'CACHE-AV1-MP4-BYTES-0123456789';
        $this->fakeYtdlp($bytes, $argsLog);
        $this->fakeFfprobe('av1', 720, 180);

        Http::fake(['*' => Http::response('sidecar-must-not-be-called', 500)]);

        $videoId = 'dQw4w9WgXcQ';
        $first = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);

        $first->assertOk();
        $payload = $first->json();
        $this->assertSame(['provider', 'stream_url', 'mime_type', 'expires_at'], array_keys($payload));
        $this->assertSame('youtubejs', $payload['provider']);
        $this->assertSame('video/mp4', $payload['mime_type']);
        $this->assertStringStartsWith('/api/local/room/playback/stream/'.$videoId.'?', $payload['stream_url']);
        $this->assertStringContainsString('signature=', $payload['stream_url']);
        $this->assertStringEndsWith('+07:00', $payload['expires_at']);
        $this->assertTrue(Carbon::parse($payload['expires_at'])->equalTo(now()->addSeconds(600)));

        $cacheKey = hash('sha256', $videoId.'v1');
        $expectedPath = $dir.'/'.hash('sha256', $cacheKey).'.mp4';
        $entry = MediaCacheEntry::query()->where('video_id', $videoId)->first();
        $this->assertNotNull($entry);
        $this->assertSame($cacheKey, $entry->cache_key);
        $this->assertSame($expectedPath, $entry->file_path);
        $this->assertSame(strlen($bytes), $entry->size_bytes);
        $this->assertSame(180, $entry->duration_seconds);
        $this->assertSame('av01', $entry->codec);
        $this->assertSame('ytdlp', $entry->engine);
        $this->assertSame(0, $entry->play_count);
        $this->assertNotNull($entry->last_played_at);
        $this->assertSame($bytes, file_get_contents($expectedPath));
        $this->assertSame(0600, fileperms($expectedPath) & 0777);
        $this->assertSame(0700, fileperms($dir) & 0777);
        $this->assertSame([basename($expectedPath)], $this->dirEntries($dir));

        $args = file($argsLog, FILE_IGNORE_NEW_LINES);
        $this->assertIsArray($args);
        $this->assertSame(self::AV1_FORMAT, $args[array_search('-f', $args, true) + 1]);
        $this->assertSame((string) (192 * 1024 * 1024), $args[array_search('--max-filesize', $args, true) + 1]);
        $this->assertSame('duration <= 900', $args[array_search('--match-filter', $args, true) + 1]);
        $this->assertSame('mp4', $args[array_search('--merge-output-format', $args, true) + 1]);
        $this->assertSame(config('youtube.ffmpeg_path'), $args[array_search('--ffmpeg-location', $args, true) + 1]);
        Http::assertSentCount(0);

        $firstPlayedAt = $entry->last_played_at->timestamp;
        @unlink($argsLog);
        Carbon::setTestNow(now()->addMinutes(5));

        $second = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);

        $second->assertOk();
        $this->assertSame(['provider', 'stream_url', 'mime_type', 'expires_at'], array_keys($second->json()));
        $this->assertSame('youtubejs', $second->json('provider'));
        $this->assertSame('video/mp4', $second->json('mime_type'));
        $this->assertStringStartsWith('/api/local/room/playback/stream/'.$videoId.'?', $second->json('stream_url'));
        $this->assertTrue(Carbon::parse($second->json('expires_at'))->equalTo(now()->addSeconds(600)));
        $this->assertFileDoesNotExist($argsLog);
        Http::assertSentCount(0);

        $entry->refresh();
        $this->assertSame(1, $entry->play_count);
        $this->assertGreaterThan($firstPlayedAt, $entry->last_played_at->timestamp);
        $this->assertSame(now()->timestamp, $entry->last_played_at->timestamp);

        $this->flushHeaders();
        $streamPath = $second->json('stream_url');
        $stream = $this->get($streamPath);
        $stream->assertOk();
        $stream->assertHeader('Content-Type', 'video/mp4');
        $this->assertSame($bytes, $stream->streamedContent());

        $range = $this->get($streamPath, ['Range' => 'bytes=0-3']);
        $range->assertStatus(206);
        $range->assertHeader('Content-Type', 'video/mp4');
        $range->assertHeader('Content-Range', 'bytes 0-3/'.strlen($bytes));
        $range->assertHeader('Content-Length', '4');
        $this->assertSame(substr($bytes, 0, 4), $range->streamedContent());

        $this->assertSame([], glob($dir.'/.tmp-*'));
        $this->assertSame([], glob($dir.'/*.part'));
    }

    public function test_cache_disabled_writes_nothing_and_uses_legacy_pipeline(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $dir = $this->configureCacheDir();
        $muxDir = $this->configureMuxDir();
        $this->fakeFfmpeg('LEGACY-MUX-OUTPUT');
        $ytdlpLog = $this->tempFile('ytdlp-args', '.log');
        $this->fakeYtdlp('SHOULD-NOT-RUN', $ytdlpLog);
        $this->fakeFfprobe('av1', 720, 120);
        config([
            'youtube.cache.enabled' => false,
            'youtube.ytdlp.enabled' => true,
        ]);

        $videoId = 'dQw4w9WgXcQ';
        Http::fake([
            'http://yt.test/source/'.$videoId => Http::response([
                'stream_url' => 'https://r1.googlevideo.com/videoplayback?sig=secret',
                'mime_type' => 'video/mp4',
                'expires_at' => now()->addHour()->toIso8601String(),
            ]),
            'https://r1.googlevideo.com/*' => Http::response('provider-source', 200),
        ]);

        $response = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);

        $response->assertOk();
        $response->assertJsonPath('provider', 'youtubejs');
        $this->assertSame('LEGACY-MUX-OUTPUT', file_get_contents($muxDir.'/'.hash('sha256', $videoId).'.mp4'));
        $this->assertFileDoesNotExist($ytdlpLog);
        $this->assertDirectoryDoesNotExist($dir);
        $this->assertSame(0, MediaCacheEntry::query()->count());
        Http::assertSentCount(2);
    }

    public function test_lru_eviction_skips_playing_video_and_evicts_next_oldest(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-18 10:00:00'));

        $this->enableCache([
            'youtube.cache.max_mb' => 1,
            'youtube.cache.low_water_percent' => 90,
            'youtube.cache.min_free_mb' => 0,
            'youtube.cache.min_age_seconds' => 3600,
        ]);
        $dir = $this->configureCacheDir();
        $this->fakeFfprobe('av1', 720, 180);
        $cache = app(MediaCache::class);
        $content = str_repeat('a', 400 * 1024);

        $ids = ['video000001', 'video000002', 'video000003'];
        $entries = [];

        foreach ($ids as $id) {
            $entries[$id] = $this->storeEntry($cache, $id, $content);
        }

        $this->markVideoPlaying($ids[0]);
        $base = now();

        foreach ([
            [$ids[0], $base->copy()->subMinutes(30)],
            [$ids[1], $base->copy()->subMinutes(20)],
            [$ids[2], $base->copy()->subMinutes(10)],
        ] as [$id, $playedAt]) {
            MediaCacheEntry::query()->where('video_id', $id)->update([
                'created_at' => $base->copy()->subHours(2),
                'updated_at' => $base->copy()->subHours(2),
                'last_played_at' => $playedAt,
            ]);
        }

        $result = $cache->evict();

        $this->assertSame(1, $result['evicted']);
        $this->assertSame(1, $result['protected']);
        $this->assertSame([$ids[0], $ids[2]], MediaCacheEntry::query()->orderBy('video_id')->pluck('video_id')->all());
        $this->assertFileExists($entries[$ids[0]]->file_path);
        $this->assertFileDoesNotExist($entries[$ids[1]]->file_path);
        $this->assertFileExists($entries[$ids[2]]->file_path);
        $this->assertSame(2, count($this->dirEntries($dir)));
    }

    public function test_eviction_protects_files_younger_than_min_age(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-18 10:00:00'));

        $this->enableCache([
            'youtube.cache.max_mb' => 1,
            'youtube.cache.low_water_percent' => 90,
            'youtube.cache.min_free_mb' => 0,
            'youtube.cache.min_age_seconds' => 3600,
        ]);
        $this->configureCacheDir();
        $this->fakeFfprobe('av1', 720, 180);
        $cache = app(MediaCache::class);
        $content = str_repeat('b', 600 * 1024);

        $youngId = 'young000001';
        $oldId = 'older000001';
        $young = $this->storeEntry($cache, $youngId, $content);
        $old = $this->storeEntry($cache, $oldId, $content);
        $base = now();

        MediaCacheEntry::query()->where('video_id', $youngId)->update([
            'created_at' => $base->copy(),
            'updated_at' => $base->copy(),
            'last_played_at' => $base->copy()->subMinutes(30),
        ]);
        MediaCacheEntry::query()->where('video_id', $oldId)->update([
            'created_at' => $base->copy()->subHours(2),
            'updated_at' => $base->copy()->subHours(2),
            'last_played_at' => $base->copy()->subMinutes(20),
        ]);

        $result = $cache->evict();

        $this->assertSame(1, $result['evicted']);
        $this->assertSame(1, $result['protected']);
        $this->assertFileExists($young->file_path);
        $this->assertFileDoesNotExist($old->file_path);
        $this->assertSame([$youngId], MediaCacheEntry::query()->pluck('video_id')->all());
    }

    public function test_eviction_deletes_nothing_and_warns_when_all_candidates_are_protected(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-18 10:00:00'));

        $this->enableCache([
            'youtube.cache.max_mb' => 1,
            'youtube.cache.low_water_percent' => 90,
            'youtube.cache.min_free_mb' => 0,
            'youtube.cache.min_age_seconds' => 3600,
        ]);
        $this->configureCacheDir();
        $this->fakeFfprobe('av1', 720, 180);
        Log::spy();
        $cache = app(MediaCache::class);
        $content = str_repeat('c', 600 * 1024);

        $first = $this->storeEntry($cache, 'young000001', $content);
        $second = $this->storeEntry($cache, 'young000002', $content);

        $result = $cache->evict();

        $this->assertSame(0, $result['evicted']);
        $this->assertSame(2, $result['protected']);
        $this->assertFileExists($first->file_path);
        $this->assertFileExists($second->file_path);
        $this->assertSame(2, MediaCacheEntry::query()->count());

        Log::shouldHaveReceived('warning')
            ->withArgs(function (string $message, array $context = []) {
                return $message === 'youtube.cache.evict_incomplete'
                    && $context['evicted'] === 0
                    && $context['protected'] === 2;
            })
            ->once();
    }

    public function test_low_disk_free_triggers_eviction_below_quota(): void
    {
        $this->enableCache([
            'youtube.cache.max_mb' => 102400,
            'youtube.cache.low_water_percent' => 90,
            'youtube.cache.min_free_mb' => 1000000000,
            'youtube.cache.min_age_seconds' => 0,
        ]);
        $this->configureCacheDir();
        $this->fakeFfprobe('av1', 720, 180);
        $cache = app(MediaCache::class);

        $first = $this->storeEntry($cache, 'video000001', str_repeat('d', 100 * 1024));
        $second = $this->storeEntry($cache, 'video000002', str_repeat('d', 100 * 1024));

        $result = $cache->evict();

        $this->assertSame(2, $result['evicted']);
        $this->assertSame(0, $result['protected']);
        $this->assertSame(0, MediaCacheEntry::query()->count());
        $this->assertFileDoesNotExist($first->file_path);
        $this->assertFileDoesNotExist($second->file_path);
    }

    public function test_ytdlp_failure_falls_back_to_legacy_pipeline_and_does_not_cache_h264(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $this->enableCache();
        $cacheDir = $this->configureCacheDir();
        $muxDir = $this->configureMuxDir();
        $this->fakeFfmpeg('LEGACY-MUX-H264-OUTPUT');
        $ytdlpLog = $this->tempFile('ytdlp-args', '.log');
        $this->fakeYtdlp('IGNORED-PARTIAL', $ytdlpLog, exitCode: 1);
        $this->fakeFfprobe('h264', 720, 180);

        $videoId = 'dQw4w9WgXcQ';
        Http::fake([
            'http://yt.test/source/'.$videoId => Http::response([
                'stream_url' => 'https://r1.googlevideo.com/videoplayback?sig=secret',
                'mime_type' => 'video/mp4',
                'expires_at' => now()->addHour()->toIso8601String(),
            ]),
            'https://r1.googlevideo.com/*' => Http::response('provider-source', 200),
        ]);

        $response = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);

        $response->assertOk();
        $this->assertSame(['provider', 'stream_url', 'mime_type', 'expires_at'], array_keys($response->json()));
        $this->assertSame('youtubejs', $response->json('provider'));
        $this->assertFileExists($ytdlpLog);
        $this->assertSame('LEGACY-MUX-H264-OUTPUT', file_get_contents($muxDir.'/'.hash('sha256', $videoId).'.mp4'));
        $this->assertSame(0, MediaCacheEntry::query()->count());
        $this->assertSame([], glob($cacheDir.'/*.mp4'));
        $this->assertSame([], glob($cacheDir.'/.tmp-*'));
        $this->assertSame([], glob($cacheDir.'/*.part'));
        Http::assertSentCount(2);

        $this->flushHeaders();
        $stream = $this->get($response->json('stream_url'));
        $stream->assertOk();
        $this->assertSame('LEGACY-MUX-H264-OUTPUT', $stream->streamedContent());
    }

    public function test_ytdlp_h264_result_is_served_uncached_without_sidecar_fallback(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $this->enableCache();
        $cacheDir = $this->configureCacheDir();
        $muxDir = $this->configureMuxDir();
        $this->fakeFfmpeg('UNUSED-LEGACY-FFMPEG');
        $ytdlpLog = $this->tempFile('ytdlp-args', '.log');
        $this->fakeYtdlp('YTDLP-H264-BYTES', $ytdlpLog);
        $this->fakeFfprobe('h264', 720, 180);
        Http::fake(['*' => Http::response('sidecar-must-not-be-called', 500)]);

        $videoId = 'dQw4w9WgXcQ';
        $response = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);

        $response->assertOk();
        $this->assertSame('youtubejs', $response->json('provider'));
        $this->assertSame('video/mp4', $response->json('mime_type'));
        $this->assertFileExists($ytdlpLog);
        $this->assertSame('YTDLP-H264-BYTES', file_get_contents($muxDir.'/'.hash('sha256', $videoId).'.mp4'));
        $this->assertSame(0, MediaCacheEntry::query()->count());
        $this->assertSame([], glob($cacheDir.'/*.mp4'));
        $this->assertSame([], glob($cacheDir.'/.tmp-*'));
        Http::assertSentCount(0);

        $this->flushHeaders();
        $stream = $this->get($response->json('stream_url'));
        $stream->assertOk();
        $this->assertSame('YTDLP-H264-BYTES', $stream->streamedContent());
    }

    public function test_total_failure_returns_503_with_no_leftover_files_or_rows(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $this->enableCache();
        $cacheDir = $this->configureCacheDir();
        $muxDir = $this->configureMuxDir();
        $this->fakeFfmpeg();
        $this->fakeYtdlp('PARTIAL-FAIL', exitCode: 1, stderr: 'ytdlp failed');
        $this->fakeFfprobe('av1', 720, 180);

        Http::fake([
            'http://yt.test/source/*' => Http::response(['error' => 'source_failed'], 502),
        ]);

        $response = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/dQw4w9WgXcQ');

        $this->assertErrorEnvelope($response, 503, 'stream_unavailable');
        $this->assertSame(0, MediaCacheEntry::query()->count());
        $this->assertSame([], $this->dirEntries($cacheDir));
        $muxLeftovers = array_values(array_filter(
            $this->dirEntries($muxDir),
            static fn (string $name) => ! str_ends_with($name, '.lock'),
        ));
        $this->assertSame([], $muxLeftovers);
        Http::assertSentCount(1);
    }

    public function test_missing_and_corrupt_cache_files_are_cleaned_and_refetched(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $this->enableCache();
        $this->configureCacheDir();
        $this->configureMuxDir();
        $this->fakeFfmpeg('UNUSED-LEGACY-FFMPEG');
        $bytes = 'AV1-REFETCH-BYTES';
        $callsLog = $this->tempFile('ytdlp-calls', '.log');
        $this->fakeYtdlp($bytes, prelude: "printf 'x\\n' >> ".escapeshellarg($callsLog));
        $this->fakeFfprobe('av1', 720, 180);
        Http::fake(['*' => Http::response('sidecar-must-not-be-called', 500)]);

        $videoId = 'dQw4w9WgXcQ';
        $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId)
            ->assertOk();

        $entry = MediaCacheEntry::query()->where('video_id', $videoId)->firstOrFail();
        $path = $entry->file_path;
        $this->assertSame(1, count(file($callsLog, FILE_IGNORE_NEW_LINES)));
        $this->assertSame($bytes, file_get_contents($path));

        unlink($path);

        $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId)
            ->assertOk();

        $entry = MediaCacheEntry::query()->where('video_id', $videoId)->firstOrFail();
        $this->assertSame(2, count(file($callsLog, FILE_IGNORE_NEW_LINES)));
        $this->assertSame($path, $entry->file_path);
        $this->assertSame($bytes, file_get_contents($path));

        file_put_contents($path, 'corrupt');

        $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId)
            ->assertOk();

        $entry = MediaCacheEntry::query()->where('video_id', $videoId)->firstOrFail();
        $this->assertSame(3, count(file($callsLog, FILE_IGNORE_NEW_LINES)));
        $this->assertSame(strlen($bytes), $entry->size_bytes);
        $this->assertSame($bytes, file_get_contents($path));
    }

    public function test_store_rejects_h264_oversized_resolution_or_duration(): void
    {
        $this->enableCache();
        $dir = $this->configureCacheDir();
        $cache = app(MediaCache::class);
        $content = 'REJECT-ME';

        $this->fakeFfprobe('h264', 720, 180);
        $this->assertNull($cache->store('video000001', $this->tempFileWith($content)));

        $this->fakeFfprobe('av1', 1080, 180);
        $this->assertNull($cache->store('video000001', $this->tempFileWith($content)));

        $this->fakeFfprobe('av1', 720, 901);
        $this->assertNull($cache->store('video000001', $this->tempFileWith($content)));

        $this->fakeFfprobe('av1', 720, 180);
        config(['youtube.ytdlp.max_mb' => 1]);
        $this->assertNull($cache->store('video000001', $this->tempFileWith(str_repeat('x', 1024 * 1024 + 1))));

        $this->assertSame(0, MediaCacheEntry::query()->count());
        $this->assertSame([], $this->dirEntries($dir));
    }

    public function test_artisan_stats_reconcile_and_clear_commands(): void
    {
        $this->enableCache();
        $dir = $this->configureCacheDir();
        $this->fakeFfprobe('av1', 720, 180);
        $cache = app(MediaCache::class);
        $entry = $this->storeEntry($cache, 'video000001', 'VALID-ENTRY-BYTES');

        $this->assertSame(0, Artisan::call('youtube:cache:stats'));
        $statsOutput = Artisan::output();
        $this->assertStringContainsString('Entri', $statsOutput);
        $this->assertStringContainsString('Aktif', $statsOutput);

        $missingRow = MediaCacheEntry::create([
            'video_id' => 'ghost000001',
            'cache_key' => hash('sha256', 'ghost000001v1'),
            'file_path' => $dir.'/'.str_repeat('f', 64).'.mp4',
            'size_bytes' => 12,
            'duration_seconds' => 10,
            'codec' => 'av01',
            'engine' => 'ytdlp',
            'last_played_at' => now(),
            'play_count' => 0,
        ]);
        $orphanFile = $dir.'/orphan-file.bin';
        file_put_contents($orphanFile, 'orphan');
        $partFile = $dir.'/stray.part';
        file_put_contents($partFile, 'part');
        $staleTmp = $dir.'/.tmp-stale';
        file_put_contents($staleTmp, 'stale');
        touch($staleTmp, now()->subHours(2)->timestamp);
        $freshTmp = $dir.'/.tmp-fresh';
        file_put_contents($freshTmp, 'fresh');
        touch($freshTmp, now()->timestamp);

        $this->assertSame(0, Artisan::call('youtube:cache:reconcile'));
        $this->assertFileExists($entry->file_path);
        $this->assertNull($missingRow->fresh());
        $this->assertFileDoesNotExist($orphanFile);
        $this->assertFileDoesNotExist($partFile);
        $this->assertFileDoesNotExist($staleTmp);
        $this->assertFileExists($freshTmp);

        $this->artisan('youtube:cache:clear')
            ->expectsConfirmation('Hapus seluruh cache media YouTube lokal?', 'no')
            ->assertSuccessful();
        $this->assertSame(1, MediaCacheEntry::query()->count());
        $this->assertFileExists($entry->file_path);

        $this->artisan('youtube:cache:clear', ['--force' => true])
            ->assertSuccessful();
        $this->assertSame(0, MediaCacheEntry::query()->count());
        $this->assertFileDoesNotExist($entry->file_path);
        $this->assertSame([], $this->dirEntries($dir));
    }

    public function test_artisan_prune_evicts_oldest_and_cleans_stale_temp_files(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-18 10:00:00'));

        $this->enableCache([
            'youtube.cache.max_mb' => 1,
            'youtube.cache.low_water_percent' => 90,
            'youtube.cache.min_free_mb' => 0,
            'youtube.cache.min_age_seconds' => 0,
        ]);
        $dir = $this->configureCacheDir();
        $this->fakeFfprobe('av1', 720, 180);
        $cache = app(MediaCache::class);
        $content = str_repeat('p', 400 * 1024);
        $ids = ['video000001', 'video000002', 'video000003'];
        $entries = [];

        foreach ($ids as $id) {
            $entries[$id] = $this->storeEntry($cache, $id, $content);
        }

        $base = now();

        foreach ([
            [$ids[0], $base->copy()->subMinutes(30)],
            [$ids[1], $base->copy()->subMinutes(20)],
            [$ids[2], $base->copy()->subMinutes(10)],
        ] as [$id, $playedAt]) {
            MediaCacheEntry::query()->where('video_id', $id)->update([
                'created_at' => $base->copy()->subHours(2),
                'updated_at' => $base->copy()->subHours(2),
                'last_played_at' => $playedAt,
            ]);
        }

        $stalePart = $dir.'/old.part';
        file_put_contents($stalePart, 'part');
        $staleTmp = $dir.'/.tmp-old';
        file_put_contents($staleTmp, 'tmp');
        touch($staleTmp, now()->subHours(2)->timestamp);
        $freshTmp = $dir.'/.tmp-fresh';
        file_put_contents($freshTmp, 'tmp');
        touch($freshTmp, now()->timestamp);

        $this->assertSame(0, Artisan::call('youtube:cache:prune'));

        $this->assertNull($entries[$ids[0]]->fresh());
        $this->assertFileDoesNotExist($entries[$ids[0]]->file_path);
        $this->assertNotNull($entries[$ids[1]]->fresh());
        $this->assertNotNull($entries[$ids[2]]->fresh());
        $this->assertSame(2, MediaCacheEntry::query()->count());
        $this->assertFileDoesNotExist($stalePart);
        $this->assertFileDoesNotExist($staleTmp);
        $this->assertFileExists($freshTmp);
    }

    public function test_scheduler_registers_cache_prune_every_ten_minutes(): void
    {
        $schedule = app(Schedule::class);
        $event = collect($schedule->events())
            ->first(fn ($event) => str_contains((string) $event->command, 'youtube:cache:prune'));

        $this->assertNotNull($event);
        $this->assertSame('*/10 * * * *', $event->expression);
        $this->assertTrue($event->withoutOverlapping);
    }

    /**
     * @param  array<string, mixed>  $overrides
     */
    private function enableCache(array $overrides = []): void
    {
        config(array_merge([
            'youtube.cache.enabled' => true,
            'youtube.cache.max_mb' => 102400,
            'youtube.cache.low_water_percent' => 90,
            'youtube.cache.min_free_mb' => 0,
            'youtube.cache.min_age_seconds' => 0,
            'youtube.cache.signed_url_ttl_seconds' => 600,
            'youtube.ytdlp.enabled' => true,
            'youtube.ytdlp.max_mb' => 192,
            'youtube.ytdlp.timeout' => 150,
        ], $overrides));
    }

    private function enableSource(): void
    {
        config([
            'youtube.stream_enabled' => true,
            'youtube.source_url' => 'http://yt.test',
        ]);
    }

    private function configureCacheDir(): string
    {
        $dir = sys_get_temp_dir().'/karaoke-cache-test-'.Str::random(12);
        $this->tempDirs[] = $dir;
        config(['youtube.cache.dir' => $dir]);

        return $dir;
    }

    private function configureMuxDir(): string
    {
        $dir = sys_get_temp_dir().'/karaoke-mux-test-'.Str::random(12);
        $this->tempDirs[] = $dir;
        config(['youtube.mux_dir' => $dir]);

        return $dir;
    }

    private function roomClientHeaders(): array
    {
        $room = $this->makeRoom();
        $token = $this->makeDeviceToken($room, Device::TYPE_ROOM_CLIENT);

        return $this->deviceHeaders($token);
    }

    private function tempFile(string $prefix, string $suffix = ''): string
    {
        $path = sys_get_temp_dir().'/'.$prefix.'-'.Str::random(12).$suffix;
        $this->tempFiles[] = $path;

        return $path;
    }

    private function tempFileWith(string $content): string
    {
        $path = $this->tempFile('cache-src', '.mp4');
        file_put_contents($path, $content);

        return $path;
    }

    private function storeEntry(MediaCache $cache, string $videoId, string $content): MediaCacheEntry
    {
        $stored = $cache->store($videoId, $this->tempFileWith($content), [
            'engine' => MediaCacheEntry::ENGINE_YTDLP,
        ]);

        $this->assertNotNull($stored, 'store() failed for '.$videoId);

        return MediaCacheEntry::query()->where('video_id', $videoId)->firstOrFail();
    }

    private function markVideoPlaying(string $videoId): void
    {
        $room = $this->makeRoom();
        $session = $this->makeActiveSession($room);
        $item = QueueItem::create([
            'session_id' => $session->id,
            'youtube_url' => 'https://www.youtube.com/watch?v='.$videoId,
            'youtube_video_id' => $videoId,
            'title' => 'Sedang diputar',
            'position' => 1,
            'status' => QueueItem::STATUS_PLAYING,
        ]);
        PlaybackState::create([
            'room_id' => $room->id,
            'session_id' => $session->id,
            'current_item_id' => $item->id,
            'status' => PlaybackState::STATUS_PLAYING,
            'position_seconds' => 0,
            'volume' => 100,
        ]);
    }

    private function fakeFfmpeg(
        string $output = 'FAKE-MP4-DATA',
        ?string $argsLog = null,
        string $stdout = '',
        int $exitCode = 0,
        string $prelude = '',
    ): string {
        $script = $this->tempFile('fake-ffmpeg', '.sh');
        $lines = ['#!/bin/sh'];

        if ($argsLog !== null) {
            $lines[] = "printf '%s\\n' \"\$@\" > ".escapeshellarg($argsLog);
        }

        if ($prelude !== '') {
            $lines[] = $prelude;
        }

        $lines[] = 'for last do :; done';
        $lines[] = 'printf \'%s\' '.escapeshellarg($output).' > "$last"';

        if ($stdout !== '') {
            $lines[] = 'printf \'%s\' '.escapeshellarg($stdout);
        }

        $lines[] = 'exit '.$exitCode;

        file_put_contents($script, implode("\n", $lines)."\n");
        chmod($script, 0755);
        config(['youtube.ffmpeg_path' => $script]);

        return $script;
    }

    private function fakeYtdlp(
        string $output = 'FAKE-YTDLP-MP4',
        ?string $argsLog = null,
        int $exitCode = 0,
        string $prelude = '',
        string $stderr = '',
    ): string {
        $script = $this->tempFile('fake-ytdlp', '.sh');
        $lines = [
            '#!/bin/sh',
            'out=""',
            'prev=""',
            'for arg do',
            '  if [ "$prev" = "-o" ]; then out="$arg"; fi',
            '  prev="$arg"',
            'done',
            'out=$(printf \'%s\' "$out" | sed \'s/%(ext)s/mp4/\')',
        ];

        if ($argsLog !== null) {
            $lines[] = "printf '%s\\n' \"\$@\" > ".escapeshellarg($argsLog);
        }

        if ($prelude !== '') {
            $lines[] = $prelude;
        }

        if ($stderr !== '') {
            $lines[] = 'printf \'%s\' '.escapeshellarg($stderr).' >&2';
        }

        $lines[] = 'printf \'%s\' '.escapeshellarg($output).' > "$out"';
        $lines[] = 'exit '.$exitCode;

        file_put_contents($script, implode("\n", $lines)."\n");
        chmod($script, 0755);
        config(['youtube.ytdlp.path' => $script]);

        return $script;
    }

    private function fakeFfprobe(
        string $codec = 'av1',
        int $height = 720,
        int|float $duration = 180,
        int $exitCode = 0,
        ?string $rawOutput = null,
    ): string {
        $script = $this->tempFile('fake-ffprobe', '.sh');
        $json = $rawOutput ?? json_encode([
            'format' => ['duration' => (string) $duration],
            'streams' => [[
                'codec_type' => 'video',
                'codec_name' => $codec,
                'width' => $height > 0 ? (int) round($height * 16 / 9) : 0,
                'height' => $height,
                'duration' => (string) $duration,
                'disposition' => ['attached_pic' => 0],
            ]],
        ], JSON_THROW_ON_ERROR);

        $lines = [
            '#!/bin/sh',
            "printf '%s' ".escapeshellarg($json),
            'exit '.$exitCode,
        ];

        file_put_contents($script, implode("\n", $lines)."\n");
        chmod($script, 0755);
        config(['youtube.ffprobe_path' => $script]);

        return $script;
    }

    /**
     * @return array<int, string>
     */
    private function dirEntries(string $dir): array
    {
        if (! is_dir($dir)) {
            return [];
        }

        $entries = array_values(array_filter(
            scandir($dir) ?: [],
            static fn (string $name) => $name !== '.' && $name !== '..',
        ));

        sort($entries);

        return $entries;
    }

    private function removeDirectory(string $dir): void
    {
        if (! is_dir($dir)) {
            return;
        }

        foreach (scandir($dir) ?: [] as $entry) {
            if ($entry === '.' || $entry === '..') {
                continue;
            }

            $path = $dir.'/'.$entry;

            if (is_dir($path) && ! is_link($path)) {
                $this->removeDirectory($path);
            } else {
                @unlink($path);
            }
        }

        @rmdir($dir);
    }
}
