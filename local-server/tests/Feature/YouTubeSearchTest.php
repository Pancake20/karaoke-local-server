<?php

namespace Tests\Feature;

use App\Models\Device;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class YouTubeSearchTest extends TestCase
{
    private function deviceHeadersForRoom(): array
    {
        $room = $this->makeRoom();
        $this->makeActiveSession($room);
        $token = $this->makeDeviceToken($room, Device::TYPE_ROOM_CLIENT);

        return $this->deviceHeaders($token);
    }

    private function configureSidecar(array $overrides = []): void
    {
        config(array_merge([
            'youtube.search_enabled' => true,
            'youtube.search_provider' => 'sidecar',
            'youtube.search_url' => 'http://yt.test',
            'youtube.search_cache_seconds' => 600,
            'youtube.search_empty_cache_seconds' => 30,
            'youtube.search_per_device_per_minute' => 60,
        ], $overrides));
    }

    private function sidecarBody(array $ids = ['dQw4w9WgXcQ']): array
    {
        return [
            'results' => array_map(fn (string $id) => [
                'video_id' => $id,
                'title' => 'Lagu '.$id,
                'channel_title' => 'Channel',
                'thumbnail_url' => 'https://img.example/'.$id.'.jpg',
                'youtube_url' => 'https://www.youtube.com/watch?v='.$id,
            ], $ids),
        ];
    }

    public function test_dataapi_provider_maps_official_results_and_sends_key(): void
    {
        config([
            'youtube.search_enabled' => true,
            'youtube.search_provider' => 'dataapi',
            'youtube.data_api_key' => 'test-key',
            'youtube.search_url' => '',
            'youtube.search_cache_seconds' => 60,
        ]);

        Http::fake(function (Request $request) {
            $this->assertStringStartsWith('https://www.googleapis.com/youtube/v3/search', $request->url());
            $this->assertSame('test-key', $request['key']);
            $this->assertSame('snippet', $request['part']);
            $this->assertSame('video', $request['type']);
            $this->assertSame(4, (int) $request['maxResults']);

            return Http::response([
                'items' => [
                    [
                        'id' => ['kind' => 'youtube#video', 'videoId' => 'dQw4w9WgXcQ'],
                        'snippet' => [
                            'title' => 'Never Gonna Give You Up',
                            'channelTitle' => 'Rick Astley',
                            'thumbnails' => ['high' => ['url' => 'https://img.example/rick.jpg']],
                        ],
                    ],
                    [
                        'id' => ['videoId' => 'bad'],
                        'snippet' => ['title' => 'Invalid'],
                    ],
                    [
                        'id' => ['videoId' => 'abcdefghijk'],
                        'snippet' => ['title' => 'Lagu Dua', 'channelTitle' => 'Channel Dua'],
                    ],
                ],
            ], 200);
        });

        $headers = $this->deviceHeadersForRoom();

        $response = $this->withHeaders($headers)
            ->getJson('/api/local/room/youtube/search?q=Lagu&maxResults=4');
        $response->assertOk();
        $results = $response->json();
        $this->assertCount(2, $results);
        $this->assertSame(
            ['video_id', 'title', 'channel_title', 'thumbnail_url', 'youtube_url'],
            array_keys($results[0]),
        );
        $this->assertSame('dQw4w9WgXcQ', $results[0]['video_id']);
        $this->assertSame('Never Gonna Give You Up', $results[0]['title']);
        $this->assertSame('Rick Astley', $results[0]['channel_title']);
        $this->assertSame('https://img.example/rick.jpg', $results[0]['thumbnail_url']);
        $this->assertSame('https://www.youtube.com/watch?v=dQw4w9WgXcQ', $results[0]['youtube_url']);
        $this->assertSame('abcdefghijk', $results[1]['video_id']);
        $this->assertSame('Channel Dua', $results[1]['channel_title']);
        $this->assertSame('https://img.youtube.com/vi/abcdefghijk/hqdefault.jpg', $results[1]['thumbnail_url']);

        $cached = $this->withHeaders($headers)
            ->getJson('/api/local/room/youtube/search?q=lagu&maxResults=4');
        $cached->assertOk();
        $this->assertCount(2, $cached->json());
        Http::assertSentCount(1);
    }

    public function test_dataapi_provider_without_key_returns_503(): void
    {
        config([
            'youtube.search_enabled' => true,
            'youtube.search_provider' => 'dataapi',
            'youtube.data_api_key' => '',
        ]);
        Http::fake();

        $response = $this->withHeaders($this->deviceHeadersForRoom())
            ->getJson('/api/local/room/youtube/search?q=lagu');

        $this->assertErrorEnvelope($response, 503, 'youtube_search_unavailable');
        Http::assertNothingSent();
    }

    public function test_sidecar_provider_without_url_returns_503(): void
    {
        config([
            'youtube.search_enabled' => true,
            'youtube.search_provider' => 'sidecar',
            'youtube.search_url' => '',
        ]);
        Http::fake();

        $response = $this->withHeaders($this->deviceHeadersForRoom())
            ->getJson('/api/local/room/youtube/search?q=lagu');

        $this->assertErrorEnvelope($response, 503, 'youtube_search_unavailable');
        Http::assertNothingSent();
    }

    public function test_unknown_provider_returns_503(): void
    {
        config([
            'youtube.search_enabled' => true,
            'youtube.search_provider' => 'unknown',
        ]);
        Http::fake();

        $response = $this->withHeaders($this->deviceHeadersForRoom())
            ->getJson('/api/local/room/youtube/search?q=lagu');

        $this->assertErrorEnvelope($response, 503, 'youtube_search_unavailable');
        Http::assertNothingSent();
    }

    public function test_dataapi_upstream_failure_returns_502(): void
    {
        config([
            'youtube.search_enabled' => true,
            'youtube.search_provider' => 'dataapi',
            'youtube.data_api_key' => 'test-key',
        ]);

        Http::fake([
            'https://www.googleapis.com/youtube/v3/search*' => Http::response(['error' => 'quota'], 403),
        ]);

        $response = $this->withHeaders($this->deviceHeadersForRoom())
            ->getJson('/api/local/room/youtube/search?q=lagu');

        $this->assertErrorEnvelope($response, 502, 'youtube_search_failed');
    }

    public function test_cache_is_shared_across_rooms_and_cache_hits_do_not_consume_quota(): void
    {
        $this->configureSidecar(['youtube.search_per_device_per_minute' => 1]);

        Http::fake([
            'http://yt.test/search*' => Http::response($this->sidecarBody(), 200),
        ]);

        $roomA = $this->makeRoom();
        $this->makeActiveSession($roomA);
        $tokenA = $this->makeDeviceToken($roomA, Device::TYPE_TABLET);

        $roomB = $this->makeRoom();
        $this->makeActiveSession($roomB);
        $tokenB = $this->makeDeviceToken($roomB, Device::TYPE_TABLET);

        $first = $this->withHeaders($this->deviceHeaders($tokenA))
            ->getJson('/api/local/room/youtube/search?q=Lagu');
        $first->assertOk();
        Http::assertSentCount(1);

        // Different room, same normalized query: cache hit, no lateral call.
        $shared = $this->withHeaders($this->deviceHeaders($tokenB))
            ->getJson('/api/local/room/youtube/search?q=lagu');
        $shared->assertOk();
        Http::assertSentCount(1);

        // Same device after its one miss is still served from cache.
        $cached = $this->withHeaders($this->deviceHeaders($tokenA))
            ->getJson('/api/local/room/youtube/search?q=%20LAGU%20');
        $cached->assertOk();
        Http::assertSentCount(1);

        // A new cache miss from that device is rejected by the per-device quota.
        $limited = $this->withHeaders($this->deviceHeaders($tokenA))
            ->getJson('/api/local/room/youtube/search?q=kuota');
        $this->assertErrorEnvelope($limited, 429, 'too_many_requests');
        $retryAfter = (int) $limited->headers->get('Retry-After');
        $this->assertGreaterThanOrEqual(1, $retryAfter);
        $this->assertSame($retryAfter, $limited->json('retry_after'));
        $this->assertSame($retryAfter, $limited->json('error.retry_after'));
        Http::assertSentCount(1);
    }

    public function test_non_empty_success_is_cached_for_600_seconds(): void
    {
        $this->configureSidecar();

        Http::fake([
            'http://yt.test/search*' => Http::response($this->sidecarBody(), 200),
        ]);

        $headers = $this->deviceHeadersForRoom();

        $this->withHeaders($headers)
            ->getJson('/api/local/room/youtube/search?q=lagu&maxResults=3')
            ->assertOk();
        Http::assertSentCount(1);

        $this->travel(599)->seconds();
        $cached = $this->withHeaders($headers)
            ->getJson('/api/local/room/youtube/search?q=LAGU&maxResults=3');
        $cached->assertOk();
        $this->assertCount(1, $cached->json());
        Http::assertSentCount(1);

        $this->travel(2)->seconds();
        $this->withHeaders($headers)
            ->getJson('/api/local/room/youtube/search?q=lagu&maxResults=3')
            ->assertOk();
        Http::assertSentCount(2);
    }

    public function test_empty_success_is_cached_for_30_seconds(): void
    {
        $this->configureSidecar();

        Http::fake([
            'http://yt.test/search*' => Http::response(['results' => []], 200),
        ]);

        $headers = $this->deviceHeadersForRoom();

        $first = $this->withHeaders($headers)->getJson('/api/local/room/youtube/search?q=kosong');
        $first->assertOk();
        $this->assertSame([], $first->json());
        Http::assertSentCount(1);

        $this->travel(29)->seconds();
        $cached = $this->withHeaders($headers)->getJson('/api/local/room/youtube/search?q=KOSONG');
        $cached->assertOk();
        $this->assertSame([], $cached->json());
        Http::assertSentCount(1);

        $this->travel(2)->seconds();
        $this->withHeaders($headers)->getJson('/api/local/room/youtube/search?q=kosong')->assertOk();
        Http::assertSentCount(2);
    }

    public function test_upstream_errors_are_never_cached(): void
    {
        $this->configureSidecar();
        $attempts = 0;

        Http::fake(function (Request $request) use (&$attempts) {
            $attempts++;

            if ($attempts === 1) {
                return Http::response(['message' => 'down'], 500);
            }

            return Http::response($this->sidecarBody(), 200);
        });

        $headers = $this->deviceHeadersForRoom();

        $failed = $this->withHeaders($headers)->getJson('/api/local/room/youtube/search?q=lagu');
        $this->assertErrorEnvelope($failed, 502, 'youtube_search_failed');

        $recovered = $this->withHeaders($headers)->getJson('/api/local/room/youtube/search?q=lagu');
        $recovered->assertOk();
        $this->assertCount(1, $recovered->json());
        Http::assertSentCount(2);
    }

    public function test_sidecar_429_maps_to_local_429_with_retry_after_and_is_not_cached(): void
    {
        $this->configureSidecar();
        $attempts = 0;

        Http::fake(function (Request $request) use (&$attempts) {
            $attempts++;

            if ($attempts === 1) {
                return Http::response(
                    ['error' => 'rate_limited', 'retry_after' => 7],
                    429,
                    ['Retry-After' => '7'],
                );
            }

            return Http::response($this->sidecarBody(), 200);
        });

        $headers = $this->deviceHeadersForRoom();

        $limited = $this->withHeaders($headers)->getJson('/api/local/room/youtube/search?q=lagu');
        $this->assertErrorEnvelope($limited, 429, 'too_many_requests');
        $this->assertSame('7', $limited->headers->get('Retry-After'));
        $this->assertSame(7, $limited->json('retry_after'));
        $this->assertSame(7, $limited->json('error.retry_after'));
        $this->assertSame(7, $limited->json('meta.retry_after'));
        $this->assertStringContainsString('Terlalu banyak', (string) $limited->json('message'));

        $recovered = $this->withHeaders($headers)->getJson('/api/local/room/youtube/search?q=lagu');
        $recovered->assertOk();
        $this->assertCount(1, $recovered->json());
        Http::assertSentCount(2);
    }

    public function test_sidecar_429_falls_back_to_body_retry_after_when_header_is_missing(): void
    {
        $this->configureSidecar();

        Http::fake([
            'http://yt.test/search*' => Http::response(
                ['error' => 'rate_limited', 'retry_after' => 5],
                429,
            ),
        ]);

        $response = $this->withHeaders($this->deviceHeadersForRoom())
            ->getJson('/api/local/room/youtube/search?q=lagu');

        $this->assertErrorEnvelope($response, 429, 'too_many_requests');
        $this->assertSame('5', $response->headers->get('Retry-After'));
        $this->assertSame(5, $response->json('retry_after'));
    }

    public function test_sidecar_429_without_retry_after_details_uses_safe_fallback(): void
    {
        $this->configureSidecar();

        Http::fake([
            'http://yt.test/search*' => Http::response(['error' => 'rate_limited'], 429),
        ]);

        $response = $this->withHeaders($this->deviceHeadersForRoom())
            ->getJson('/api/local/room/youtube/search?q=lagu');

        $this->assertErrorEnvelope($response, 429, 'too_many_requests');
        $retryAfter = (int) $response->headers->get('Retry-After');
        $this->assertGreaterThanOrEqual(1, $retryAfter);
        $this->assertSame($retryAfter, $response->json('retry_after'));
    }

    public function test_per_device_cache_miss_limit_is_60_per_minute_and_isolated_per_device(): void
    {
        $this->configureSidecar(['youtube.search_per_device_per_minute' => 60]);

        Http::fake(function (Request $request) {
            return Http::response($this->sidecarBody(['aaaaaaaaaaa']), 200);
        });

        $roomA = $this->makeRoom();
        $this->makeActiveSession($roomA);
        $tokenA = $this->makeDeviceToken($roomA, Device::TYPE_TABLET);

        for ($i = 0; $i < 60; $i++) {
            $response = $this->withHeaders($this->deviceHeaders($tokenA))
                ->getJson('/api/local/room/youtube/search?q=lagu-'.$i);
            $response->assertOk();
        }
        Http::assertSentCount(60);

        $limited = $this->withHeaders($this->deviceHeaders($tokenA))
            ->getJson('/api/local/room/youtube/search?q=lagu-over');
        $this->assertErrorEnvelope($limited, 429, 'too_many_requests');
        $retryAfter = (int) $limited->headers->get('Retry-After');
        $this->assertGreaterThanOrEqual(1, $retryAfter);
        $this->assertSame($retryAfter, $limited->json('retry_after'));
        Http::assertSentCount(60);

        $cached = $this->withHeaders($this->deviceHeaders($tokenA))
            ->getJson('/api/local/room/youtube/search?q=lagu-0');
        $cached->assertOk();
        Http::assertSentCount(60);

        $roomB = $this->makeRoom();
        $this->makeActiveSession($roomB);
        $tokenB = $this->makeDeviceToken($roomB, Device::TYPE_TABLET);
        $otherDevice = $this->withHeaders($this->deviceHeaders($tokenB))
            ->getJson('/api/local/room/youtube/search?q=lagu-b');
        $otherDevice->assertOk();
        Http::assertSentCount(61);
    }

    public function test_sidecar_receives_opaque_stable_device_key_header(): void
    {
        $this->configureSidecar();
        $room = $this->makeRoom();
        $this->makeActiveSession($room);
        $token = $this->makeDeviceToken($room, Device::TYPE_TABLET);
        $device = Device::query()
            ->where('room_id', $room->id)
            ->where('device_type', Device::TYPE_TABLET)
            ->firstOrFail();

        $seenKeys = [];
        Http::fake(function (Request $request) use (&$seenKeys) {
            $header = $request->header('X-Device-Key');
            $seenKeys[] = is_array($header) ? ($header[0] ?? '') : $header;

            return Http::response($this->sidecarBody(), 200);
        });

        $this->withHeaders($this->deviceHeaders($token))
            ->getJson('/api/local/room/youtube/search?q=lagu')
            ->assertOk();
        $this->withHeaders($this->deviceHeaders($token))
            ->getJson('/api/local/room/youtube/search?q=lagu-dua')
            ->assertOk();

        $expected = hash('sha256', 'youtube-search-device|'.$device->id);
        $this->assertSame([$expected, $expected], $seenKeys);
        $this->assertStringNotContainsString($token, $expected);
    }

    public function test_unavailable_search_does_not_consume_device_quota(): void
    {
        $this->configureSidecar([
            'youtube.search_url' => '',
            'youtube.search_per_device_per_minute' => 1,
        ]);
        Http::fake();

        $room = $this->makeRoom();
        $this->makeActiveSession($room);
        $token = $this->makeDeviceToken($room, Device::TYPE_TABLET);
        $headers = $this->deviceHeaders($token);

        $unavailable = $this->withHeaders($headers)
            ->getJson('/api/local/room/youtube/search?q=lagu');
        $this->assertErrorEnvelope($unavailable, 503, 'youtube_search_unavailable');

        config(['youtube.search_url' => 'http://yt.test']);
        Http::fake([
            'http://yt.test/search*' => Http::response($this->sidecarBody(), 200),
        ]);

        $ok = $this->withHeaders($headers)
            ->getJson('/api/local/room/youtube/search?q=lagu');
        $ok->assertOk();
        Http::assertSentCount(1);
    }

    public function test_unauthenticated_and_inactive_session_search_contracts_remain(): void
    {
        $room = $this->makeRoom();
        $token = $this->makeDeviceToken($room, Device::TYPE_TABLET);

        $guest = $this->getJson('/api/local/room/youtube/search?q=lagu');
        $this->assertErrorEnvelope($guest, 401, 'unauthenticated');

        $inactive = $this->withHeaders($this->deviceHeaders($token))
            ->getJson('/api/local/room/youtube/search?q=lagu');
        $this->assertErrorEnvelope($inactive, 409, 'operation_rejected');
    }
}
