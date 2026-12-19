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
}
