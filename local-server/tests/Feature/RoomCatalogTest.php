<?php

namespace Tests\Feature;

use App\Models\Device;
use App\Models\KaraokeSession;
use App\Models\MediaCacheEntry;
use App\Models\QueueItem;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Tests\TestCase;

class RoomCatalogTest extends TestCase
{
    /** @var array<int, string> */
    private array $tempDirs = [];

    private ?string $cacheDirPath = null;

    protected function tearDown(): void
    {
        $this->cacheDirPath = null;

        foreach ($this->tempDirs as $dir) {
            if (is_dir($dir)) {
                foreach (glob($dir.'/*') ?: [] as $file) {
                    @unlink($file);
                }
                @rmdir($dir);
            }
        }

        parent::tearDown();
    }

    private function cacheDir(): string
    {
        if ($this->cacheDirPath !== null) {
            return $this->cacheDirPath;
        }

        $dir = sys_get_temp_dir().'/karaoke-catalog-test-'.Str::random(12);
        mkdir($dir, 0700, true);
        $this->tempDirs[] = $dir;
        config(['youtube.cache.dir' => $dir]);

        return $this->cacheDirPath = $dir;
    }

    private function entry(
        string $videoId,
        array $attributes = [],
        string $bytes = 'CACHE-BYTES',
        bool $writeFile = true,
    ): MediaCacheEntry {
        $dir = $this->cacheDir();
        $path = $dir.'/'.hash('sha256', $videoId.'v1').'.mp4';

        if ($writeFile) {
            file_put_contents($path, $bytes);
        }

        return MediaCacheEntry::create(array_merge([
            'video_id' => $videoId,
            'cache_key' => hash('sha256', $videoId.'v1'),
            'file_path' => $path,
            'size_bytes' => strlen($bytes),
            'duration_seconds' => 180,
            'codec' => MediaCacheEntry::CODEC_AV1,
            'engine' => MediaCacheEntry::ENGINE_YTDLP,
            'last_played_at' => now(),
            'play_count' => 0,
        ], $attributes));
    }

    private function queueItem(string $roomName, string $videoId, array $attributes = []): QueueItem
    {
        $room = $this->makeRoom(['name' => $roomName]);
        $session = $this->makeActiveSession($room);

        return QueueItem::create(array_merge([
            'session_id' => $session->id,
            'youtube_url' => 'https://www.youtube.com/watch?v='.$videoId,
            'youtube_video_id' => $videoId,
            'title' => 'Judul '.$videoId,
            'channel_title' => 'Kanal '.$videoId,
            'thumbnail_url' => 'https://img.youtube.com/vi/'.$videoId.'/hqdefault.jpg',
            'position' => 1,
            'status' => QueueItem::STATUS_QUEUED,
        ], $attributes));
    }

    private function deviceToken(?string $roomName = 'Ruang Satu', string $type = Device::TYPE_TABLET): string
    {
        $room = $this->makeRoom(['name' => $roomName]);

        return $this->makeDeviceToken($room, $type);
    }

    public function test_catalog_requires_device_token(): void
    {
        $guest = $this->getJson('/api/local/room/catalog');
        $this->assertErrorEnvelope($guest, 401, 'unauthenticated');

        $badToken = $this->withHeaders($this->deviceHeaders('dev_invalid'))->getJson('/api/local/room/catalog');
        $this->assertErrorEnvelope($badToken, 401, 'unauthenticated');
    }

    public function test_catalog_rejects_invalid_query_parameters(): void
    {
        $token = $this->deviceToken();
        $headers = $this->deviceHeaders($token);

        $badSort = $this->withHeaders($headers)->getJson('/api/local/room/catalog?sort=oldest');
        $badSort->assertStatus(422)->assertJsonStructure(['errors' => ['sort']]);

        $badPerPage = $this->withHeaders($headers)->getJson('/api/local/room/catalog?per_page=51');
        $badPerPage->assertStatus(422)->assertJsonStructure(['errors' => ['per_page']]);

        $badPage = $this->withHeaders($headers)->getJson('/api/local/room/catalog?page=0');
        $badPage->assertStatus(422)->assertJsonStructure(['errors' => ['page']]);

        $tooLong = $this->withHeaders($headers)->getJson('/api/local/room/catalog?q='.str_repeat('a', 101));
        $tooLong->assertStatus(422)->assertJsonStructure(['errors' => ['q']]);
    }

    public function test_catalog_returns_valid_entries_with_metadata_join(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-18 10:00:00'));

        $this->entry('vid00000001', [
            'duration_seconds' => 213,
            'last_played_at' => now()->subHour(),
            'play_count' => 3,
        ]);
        $this->queueItem('Ruang Melati', 'vid00000001', [
            'title' => 'Lagu Pertama',
            'channel_title' => 'Kanal Satu',
        ]);

        $token = $this->deviceToken();
        $response = $this->withHeaders($this->deviceHeaders($token))->getJson('/api/local/room/catalog');

        $response->assertOk()->assertExactJson([
            'items' => [[
                'video_id' => 'vid00000001',
                'title' => 'Lagu Pertama',
                'channel_title' => 'Kanal Satu',
                'thumbnail_url' => 'https://img.youtube.com/vi/vid00000001/hqdefault.jpg',
                'duration_seconds' => 213,
                'room_name' => 'Ruang Melati',
                'last_played_at' => '2026-12-18T09:00:00+07:00',
                'play_count' => 3,
                'codec' => 'av01',
            ]],
            'meta' => [
                'page' => 1,
                'per_page' => 24,
                'total' => 1,
                'has_more' => false,
            ],
        ]);
    }

    public function test_catalog_paginates_and_reports_has_more(): void
    {
        foreach (range(1, 5) as $i) {
            $videoId = sprintf('pag%08d', $i);
            $this->entry($videoId);
        }

        $token = $this->deviceToken();
        $headers = $this->deviceHeaders($token);

        $first = $this->withHeaders($headers)->getJson('/api/local/room/catalog?per_page=2&page=1');
        $first->assertOk();
        $this->assertCount(2, $first->json('items'));
        $this->assertSame(['page' => 1, 'per_page' => 2, 'total' => 5, 'has_more' => true], $first->json('meta'));

        $last = $this->withHeaders($headers)->getJson('/api/local/room/catalog?per_page=2&page=3');
        $last->assertOk();
        $this->assertCount(1, $last->json('items'));
        $this->assertSame(['page' => 3, 'per_page' => 2, 'total' => 5, 'has_more' => false], $last->json('meta'));

        $beyond = $this->withHeaders($headers)->getJson('/api/local/room/catalog?per_page=2&page=9');
        $beyond->assertOk();
        $this->assertSame([], $beyond->json('items'));
    }

    public function test_catalog_sorts_by_recent_and_plays(): void
    {
        $this->entry('sort0000001', ['last_played_at' => now()->subHours(3), 'play_count' => 9]);
        $this->entry('sort0000002', ['last_played_at' => now()->subHour(), 'play_count' => 1]);
        $this->entry('sort0000003', ['last_played_at' => null, 'play_count' => 5]);

        $token = $this->deviceToken();
        $headers = $this->deviceHeaders($token);

        $recent = $this->withHeaders($headers)->getJson('/api/local/room/catalog?sort=recent');
        $recent->assertOk();
        $this->assertSame(
            ['sort0000002', 'sort0000001', 'sort0000003'],
            array_column($recent->json('items'), 'video_id'),
        );

        $plays = $this->withHeaders($headers)->getJson('/api/local/room/catalog?sort=plays');
        $plays->assertOk();
        $this->assertSame(
            ['sort0000001', 'sort0000003', 'sort0000002'],
            array_column($plays->json('items'), 'video_id'),
        );
    }

    public function test_catalog_searches_title_and_channel(): void
    {
        $videoA = 'srch0000001';
        $videoB = 'srch0000002';
        $this->entry($videoA);
        $this->entry($videoB);
        $this->queueItem('Ruang A', $videoA, ['title' => 'Awan Putih', 'channel_title' => 'Langit']);
        $this->queueItem('Ruang A', $videoB, ['title' => 'Bintang Malam', 'channel_title' => 'Senja']);

        $token = $this->deviceToken();
        $headers = $this->deviceHeaders($token);

        $byTitle = $this->withHeaders($headers)->getJson('/api/local/room/catalog?q=awan');
        $byTitle->assertOk();
        $this->assertSame([$videoA], array_column($byTitle->json('items'), 'video_id'));
        $this->assertSame(['page' => 1, 'per_page' => 24, 'total' => 1, 'has_more' => false], $byTitle->json('meta'));

        $byChannel = $this->withHeaders($headers)->getJson('/api/local/room/catalog?q=SENJA');
        $byChannel->assertOk();
        $this->assertSame([$videoB], array_column($byChannel->json('items'), 'video_id'));

        $none = $this->withHeaders($headers)->getJson('/api/local/room/catalog?q=tidakada');
        $none->assertOk();
        $this->assertSame([], $none->json('items'));
        $this->assertSame(0, $none->json('meta.total'));
    }

    public function test_catalog_excludes_entries_with_missing_or_mismatched_files(): void
    {
        $valid = $this->entry('file0000001');
        $missing = $this->entry('file0000002', [], 'ABC', false);
        $mismatch = $this->entry('file0000003', ['size_bytes' => 999], 'SECRETS');

        $token = $this->deviceToken();
        $response = $this->withHeaders($this->deviceHeaders($token))->getJson('/api/local/room/catalog');

        $response->assertOk();
        $this->assertSame([$valid->video_id], array_column($response->json('items'), 'video_id'));

        // Read-only validation must not clean up rows or touch LRU metadata.
        $this->assertDatabaseHas('media_cache_entries', ['video_id' => $missing->video_id]);
        $this->assertDatabaseHas('media_cache_entries', ['video_id' => $mismatch->video_id]);
        $this->assertDatabaseHas('media_cache_entries', ['video_id' => $valid->video_id]);
        $this->assertSame(0, $valid->fresh()->play_count);
    }

    public function test_catalog_uses_latest_queue_metadata_and_falls_back_without_history(): void
    {
        $this->entry('meta0000001', ['duration_seconds' => null]);
        $this->entry('meta0000002');

        $this->queueItem('Ruang Lama', 'meta0000001', [
            'title' => 'Judul Lama',
            'channel_title' => 'Lama',
            'created_at' => now()->subDay(),
        ]);
        $this->queueItem('Ruang Baru', 'meta0000001', [
            'title' => 'Judul Baru',
            'channel_title' => null,
            'created_at' => now(),
        ]);

        $token = $this->deviceToken();
        $response = $this->withHeaders($this->deviceHeaders($token))->getJson('/api/local/room/catalog');

        $response->assertOk();
        $items = collect($response->json('items'))->keyBy('video_id');

        $this->assertSame('Judul Baru', $items['meta0000001']['title']);
        $this->assertSame('', $items['meta0000001']['channel_title']);
        $this->assertSame('Ruang Baru', $items['meta0000001']['room_name']);
        $this->assertNull($items['meta0000001']['duration_seconds']);
        $this->assertSame('meta0000002', $items['meta0000002']['title']);
        $this->assertNull($items['meta0000002']['room_name']);
        $this->assertSame('https://img.youtube.com/vi/meta0000002/hqdefault.jpg', $items['meta0000002']['thumbnail_url']);
    }

    public function test_room_client_token_is_also_accepted(): void
    {
        $this->entry('room0000001');
        $token = $this->deviceToken('Ruang Client', Device::TYPE_ROOM_CLIENT);

        $response = $this->withHeaders($this->deviceHeaders($token))->getJson('/api/local/room/catalog');
        $response->assertOk();
        $this->assertCount(1, $response->json('items'));
    }
}
