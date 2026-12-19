<?php

namespace Tests\Feature;

use App\Models\Device;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request as ClientRequest;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;
use Tests\TestCase;

class YouTubePlaybackSourceTest extends TestCase
{
    /** @var array<int, string> */
    private array $tempFiles = [];

    /** @var array<int, string> */
    private array $tempDirs = [];

    protected function tearDown(): void
    {
        Carbon::setTestNow();

        foreach ($this->tempFiles as $file) {
            if (is_file($file)) {
                @unlink($file);
            }
        }

        foreach ($this->tempDirs as $dir) {
            $this->removeDirectory($dir);
        }

        parent::tearDown();
    }

    public function test_source_adaptive_muxes_atomic_artifact_and_serves_range_and_head(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $dir = $this->configureMuxDir();
        $expiresAt = now()->addHour()->startOfSecond();
        $argsLog = $this->tempFile('ffmpeg-args', '.log');
        $stubOutput = 'FAKE-MP4-BYTES-0123456789';
        $this->fakeFfmpeg($stubOutput, $argsLog);

        $videoBytes = 'VIDEO-SOURCE-BYTES';
        $audioBytes = 'AUDIO-SOURCE-BYTES';

        Http::fake([
            'http://yt.test/source/dQw4w9WgXcQ' => Http::response([
                'mode' => 'adaptive',
                'video' => [
                    'url' => 'https://r1.googlevideo.com/videoplayback?itag=136&sig=secret',
                    'itag' => 136,
                    'mime_type' => 'video/mp4; codecs="avc1.4d401f"',
                ],
                'audio' => [
                    'url' => 'https://r2.googlevideo.com/videoplayback?itag=140&sig=secret',
                    'itag' => 140,
                    'mime_type' => 'audio/mp4; codecs="mp4a.40.2"',
                ],
                'expires_at' => $expiresAt->toIso8601String(),
            ]),
            'https://r1.googlevideo.com/*' => Http::response($videoBytes, 200, [
                'Content-Type' => 'video/mp4',
                'Content-Length' => (string) strlen($videoBytes),
            ]),
            'https://r2.googlevideo.com/*' => Http::response($audioBytes, 200, [
                'Content-Type' => 'audio/mp4',
                'Content-Length' => (string) strlen($audioBytes),
            ]),
        ]);

        $response = $this->withHeaders($headers)->getJson('/api/local/room/playback/source/dQw4w9WgXcQ');
        $response->assertOk();

        $payload = $response->json();
        $this->assertSame(['provider', 'stream_url', 'mime_type', 'expires_at'], array_keys($payload));
        $this->assertSame('youtubejs', $payload['provider']);
        $this->assertSame('video/mp4', $payload['mime_type']);
        $this->assertStringStartsWith(
            '/api/local/room/playback/stream/dQw4w9WgXcQ?',
            $payload['stream_url'],
        );
        $this->assertStringContainsString('expires=', $payload['stream_url']);
        $this->assertStringContainsString('signature=', $payload['stream_url']);
        $this->assertStringNotContainsString('googlevideo.com', $payload['stream_url']);
        $this->assertStringEndsWith('+07:00', $payload['expires_at']);
        $this->assertTrue(Carbon::parse($payload['expires_at'])->equalTo($expiresAt));

        $hash = hash('sha256', 'dQw4w9WgXcQ');
        $artifactPath = $dir.'/'.$hash.'.mp4';
        $metaPath = $dir.'/'.$hash.'.json';
        $this->assertFileExists($artifactPath);
        $this->assertSame($stubOutput, file_get_contents($artifactPath));
        $this->assertFileExists($metaPath);

        $meta = json_decode(file_get_contents($metaPath), true, flags: JSON_THROW_ON_ERROR);
        $this->assertSame('dQw4w9WgXcQ', $meta['video_id']);
        $this->assertSame(strlen($stubOutput), $meta['size']);
        $this->assertSame('video/mp4', $meta['mime_type']);
        $this->assertSame(0600, fileperms($artifactPath) & 0777);
        $this->assertSame(0600, fileperms($metaPath) & 0777);
        $this->assertSame(0700, fileperms($dir) & 0777);
        $this->assertSame([], glob($dir.'/.tmp-*'));

        $args = file($argsLog, FILE_IGNORE_NEW_LINES);
        $cIndex = array_search('-c', $args, true);
        $this->assertNotFalse($cIndex);
        $this->assertSame('copy', $args[$cIndex + 1]);
        $movIndex = array_search('-movflags', $args, true);
        $this->assertNotFalse($movIndex);
        $this->assertSame('+faststart', $args[$movIndex + 1]);
        $this->assertSame(2, count(array_keys($args, '-i', true)));
        $this->assertContains('0:v:0', $args);
        $this->assertContains('1:a:0', $args);
        $this->assertNotContains('libx264', $args);
        $this->assertNotContains('libmp3lame', $args);

        $streamPath = $payload['stream_url'];
        $this->flushHeaders();

        $public = $this->get($streamPath);
        $public->assertOk();
        $public->assertHeader('Content-Type', 'video/mp4');
        $public->assertHeader('Accept-Ranges', 'bytes');
        $public->assertHeader('Content-Length', (string) strlen($stubOutput));
        $this->assertSame($stubOutput, $public->streamedContent());

        $range = $this->get($streamPath, ['Range' => 'bytes=0-3']);
        $range->assertStatus(206);
        $range->assertHeader('Content-Type', 'video/mp4');
        $range->assertHeader('Accept-Ranges', 'bytes');
        $range->assertHeader('Content-Range', 'bytes 0-3/'.strlen($stubOutput));
        $range->assertHeader('Content-Length', '4');
        $this->assertSame(substr($stubOutput, 0, 4), $range->streamedContent());

        $head = $this->head($streamPath);
        $head->assertOk();
        $head->assertHeader('Content-Type', 'video/mp4');
        $head->assertHeader('Accept-Ranges', 'bytes');
        $head->assertHeader('Content-Length', (string) strlen($stubOutput));

        $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/dQw4w9WgXcQ')
            ->assertOk();
        Http::assertSentCount(4);
    }

    public function test_source_muxed_downloads_single_url_and_reuses_artifact(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $dir = $this->configureMuxDir();
        $argsLog = $this->tempFile('ffmpeg-args', '.log');
        $this->fakeFfmpeg('MUXED-REMUX-OUTPUT', $argsLog);

        $providerCalls = 0;
        $expiresAt = now()->addHour()->startOfSecond();

        Http::fake([
            'http://yt.test/source/abcdefghijk' => Http::response([
                'stream_url' => 'https://r3.googlevideo.com/videoplayback?itag=22&sig=secret',
                'mime_type' => 'video/mp4; codecs="avc1.64001F, mp4a.40.2"',
                'expires_at' => $expiresAt->toIso8601String(),
            ]),
            'https://r3.googlevideo.com/*' => function () use (&$providerCalls) {
                $providerCalls++;

                return Http::response('MUXED-SOURCE-BYTES', 200, [
                    'Content-Type' => 'video/mp4',
                    'Content-Length' => '18',
                ]);
            },
        ]);

        $first = $this->withHeaders($headers)->getJson('/api/local/room/playback/source/abcdefghijk');
        $first->assertOk();
        $first->assertJsonPath('provider', 'youtubejs');
        $first->assertJsonPath('mime_type', 'video/mp4');
        $this->assertSame(1, $providerCalls);

        $args = file($argsLog, FILE_IGNORE_NEW_LINES);
        $this->assertSame(1, count(array_keys($args, '-i', true)));
        $this->assertNotContains('0:v:0', $args);

        $artifactPath = $dir.'/'.hash('sha256', 'abcdefghijk').'.mp4';
        $this->assertSame('MUXED-REMUX-OUTPUT', file_get_contents($artifactPath));
        $mtime = filemtime($artifactPath);

        $second = $this->withHeaders($headers)->getJson('/api/local/room/playback/source/abcdefghijk');
        $second->assertOk();
        $second->assertJsonPath('provider', 'youtubejs');
        $this->assertSame(1, $providerCalls);
        $this->assertSame($mtime, filemtime($artifactPath));
        $this->assertSame($first->json('expires_at'), $second->json('expires_at'));
        Http::assertSentCount(3);
    }

    public function test_source_rejects_provider_urls_outside_https_googlevideo(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $this->configureMuxDir();
        $this->fakeFfmpeg();

        $invalidUrls = [
            'http://r1.googlevideo.com/videoplayback',
            'https://evil.example.com/videoplayback',
            'https://evilgooglevideo.com/videoplayback',
            'https://r1.googlevideo.com.evil.com/videoplayback',
            'https://user@r1.googlevideo.com/videoplayback',
            'https://r1.googlevideo.com:8443/videoplayback',
            'https://googlevideo.com/videoplayback',
            '//r1.googlevideo.com/videoplayback',
            'ftp://r1.googlevideo.com/videoplayback',
            'https://r1.googlevideo.com/videoplayback with space',
        ];

        foreach ($invalidUrls as $index => $url) {
            $videoId = 'badurl'.str_pad((string) $index, 5, '0', STR_PAD_LEFT);
            $this->assertSame(11, strlen($videoId));

            Http::fake([
                'http://yt.test/source/'.$videoId => Http::response([
                    'stream_url' => $url,
                    'mime_type' => 'video/mp4',
                    'expires_at' => now()->addHour()->toIso8601String(),
                ]),
            ]);

            $response = $this->withHeaders($headers)
                ->getJson('/api/local/room/playback/source/'.$videoId);

            $this->assertErrorEnvelope($response, 503, 'stream_unavailable');
            Http::assertSentCount(1);
            Http::assertSent(fn (ClientRequest $request) => $request->url() === 'http://yt.test/source/'.$videoId);
        }
    }

    public function test_source_fails_closed_on_provider_redirect_and_http_error(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $this->configureMuxDir();
        $this->fakeFfmpeg();

        Http::fake([
            'http://yt.test/source/dQw4w9WgXcQ' => Http::response([
                'stream_url' => 'https://r1.googlevideo.com/videoplayback?sig=secret',
                'mime_type' => 'video/mp4',
                'expires_at' => now()->addHour()->toIso8601String(),
            ]),
            'https://r1.googlevideo.com/*' => Http::response('', 302, [
                'Location' => 'https://r2.googlevideo.com/redirected',
            ]),
        ]);

        $redirect = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/dQw4w9WgXcQ');
        $this->assertErrorEnvelope($redirect, 503, 'stream_unavailable');
        Http::assertSentCount(2);
        Http::assertNotSent(fn (ClientRequest $request) => str_contains($request->url(), 'r2.googlevideo.com'));

        Http::fake([
            'http://yt.test/source/dQw4w9WgXcQ' => Http::response([
                'stream_url' => 'https://r1.googlevideo.com/videoplayback?sig=secret',
                'mime_type' => 'video/mp4',
                'expires_at' => now()->addHour()->toIso8601String(),
            ]),
            'https://r1.googlevideo.com/*' => Http::response('nope', 500),
        ]);

        $failed = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/dQw4w9WgXcQ');
        $this->assertErrorEnvelope($failed, 503, 'stream_unavailable');
        Http::assertSentCount(2);
    }

    public function test_source_enforces_source_output_and_disk_limits(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $dir = $this->configureMuxDir();
        $videoId = 'dQw4w9WgXcQ';
        $expiresAt = now()->addHour()->toIso8601String();

        $sidecar = [
            'http://yt.test/source/'.$videoId => Http::response([
                'stream_url' => 'https://r1.googlevideo.com/videoplayback?sig=secret',
                'mime_type' => 'video/mp4',
                'expires_at' => $expiresAt,
            ]),
        ];

        config(['youtube.mux.source_mb' => 1]);
        $this->fakeFfmpeg();

        Http::fake($sidecar + [
            'https://r1.googlevideo.com/*' => Http::response(str_repeat('s', 1024 * 1024 + 1), 200),
        ]);

        $tooLargeSource = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);
        $this->assertErrorEnvelope($tooLargeSource, 503, 'stream_unavailable');
        $this->assertFileDoesNotExist($dir.'/'.hash('sha256', $videoId).'.mp4');
        $this->assertSame([], glob($dir.'/.tmp-*'));
        Http::assertSentCount(2);

        config(['youtube.mux.source_mb' => 96, 'youtube.mux.output_mb' => 1]);
        $outputStub = $this->tempFile('fake-ffmpeg', '.sh');
        file_put_contents(
            $outputStub,
            "#!/bin/sh\nfor last do :; done\nhead -c 1048577 /dev/zero > \"\$last\"\n",
        );
        chmod($outputStub, 0755);
        config(['youtube.ffmpeg_path' => $outputStub]);

        Http::fake($sidecar + [
            'https://r1.googlevideo.com/*' => Http::response('small-source', 200),
        ]);

        $tooLargeOutput = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);
        $this->assertErrorEnvelope($tooLargeOutput, 503, 'stream_unavailable');
        $this->assertFileDoesNotExist($dir.'/'.hash('sha256', $videoId).'.mp4');
        $this->assertSame([], glob($dir.'/.tmp-*'));

        if (! is_dir($dir)) {
            mkdir($dir, 0700, true);
        }
        file_put_contents($dir.'/other.bin', str_repeat('x', 1024 * 1024 + 1));
        config(['youtube.mux.output_mb' => 192, 'youtube.mux.disk_mb' => 1]);
        $this->fakeFfmpeg();

        Http::fake($sidecar + [
            'https://r1.googlevideo.com/*' => Http::response('small-source', 200),
        ]);

        $diskFull = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);
        $this->assertErrorEnvelope($diskFull, 503, 'stream_unavailable');
        Http::assertSentCount(1);
        $this->assertFileDoesNotExist($dir.'/'.hash('sha256', $videoId).'.mp4');
    }

    public function test_source_fails_closed_when_ffmpeg_is_missing_fails_times_out_or_exceeds_duration(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $dir = $this->configureMuxDir();
        $videoId = 'dQw4w9WgXcQ';
        $expiresAt = now()->addHour()->toIso8601String();

        $fakeHttp = function () use ($videoId, $expiresAt): void {
            Http::fake([
                'http://yt.test/source/'.$videoId => Http::response([
                    'stream_url' => 'https://r1.googlevideo.com/videoplayback?sig=secret',
                    'mime_type' => 'video/mp4',
                    'expires_at' => $expiresAt,
                ]),
                'https://r1.googlevideo.com/*' => Http::response('provider-source', 200),
            ]);
        };

        config(['youtube.ffmpeg_path' => $this->tempFile('missing-ffmpeg', '.sh')]);
        $fakeHttp();

        $missing = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);
        $this->assertErrorEnvelope($missing, 503, 'stream_unavailable');
        $this->assertFileDoesNotExist($dir.'/'.hash('sha256', $videoId).'.mp4');
        $this->assertSame([], glob($dir.'/.tmp-*'));

        $this->fakeFfmpeg('PARTIAL', exitCode: 1);
        $fakeHttp();

        $failed = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);
        $this->assertErrorEnvelope($failed, 503, 'stream_unavailable');
        $this->assertFileDoesNotExist($dir.'/'.hash('sha256', $videoId).'.mp4');
        $this->assertFileDoesNotExist($dir.'/'.hash('sha256', $videoId).'.json');
        $this->assertSame([], glob($dir.'/.tmp-*'));

        $this->fakeFfmpeg(prelude: 'exec sleep 5');
        config(['youtube.mux.process_timeout' => 1]);
        $fakeHttp();
        $startedAt = microtime(true);

        $timeout = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);
        $elapsed = microtime(true) - $startedAt;
        $this->assertErrorEnvelope($timeout, 503, 'stream_unavailable');
        $this->assertLessThan(4.0, $elapsed);
        $this->assertFileDoesNotExist($dir.'/'.hash('sha256', $videoId).'.mp4');
        $this->assertSame([], glob($dir.'/.tmp-*'));

        config(['youtube.mux.process_timeout' => 90, 'youtube.mux.duration_seconds' => 1]);
        $this->fakeFfmpeg('TOO-LONG', stdout: "out_time_us=3000000\n");
        $fakeHttp();

        $tooLong = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);
        $this->assertErrorEnvelope($tooLong, 503, 'stream_unavailable');
        $this->assertFileDoesNotExist($dir.'/'.hash('sha256', $videoId).'.mp4');
        $this->assertSame([], glob($dir.'/.tmp-*'));
    }

    public function test_source_fails_closed_when_mux_concurrency_slot_is_busy(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $dir = $this->configureMuxDir();
        mkdir($dir, 0700, true);

        $stub = $this->fakeFfmpeg();
        $this->assertFileExists($stub);
        config(['youtube.mux.concurrency' => 1]);

        $lock = fopen($dir.'/slot-0.lock', 'c');
        $this->assertNotFalse($lock);
        $this->assertTrue(flock($lock, LOCK_EX | LOCK_NB));

        $videoId = 'dQw4w9WgXcQ';
        Http::fake([
            'http://yt.test/source/'.$videoId => Http::response([
                'stream_url' => 'https://r1.googlevideo.com/videoplayback?sig=secret',
                'mime_type' => 'video/mp4',
                'expires_at' => now()->addHour()->toIso8601String(),
            ]),
        ]);

        try {
            $busy = $this->withHeaders($headers)
                ->getJson('/api/local/room/playback/source/'.$videoId);
            $this->assertErrorEnvelope($busy, 503, 'stream_unavailable');
            Http::assertSentCount(1);
            $this->assertFileDoesNotExist($dir.'/'.hash('sha256', $videoId).'.mp4');
        } finally {
            flock($lock, LOCK_UN);
            fclose($lock);
        }
    }

    public function test_source_cleans_expired_and_incomplete_files_on_later_request(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-18 10:00:00'));

        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $dir = $this->configureMuxDir();
        $this->fakeFfmpeg('CLEAN-MUX-OUTPUT');

        $firstId = 'dQw4w9WgXcQ';
        $secondId = 'abcdefghijk';

        Http::fake([
            'http://yt.test/source/'.$firstId => Http::response([
                'stream_url' => 'https://r1.googlevideo.com/videoplayback?sig=secret',
                'mime_type' => 'video/mp4',
                'expires_at' => now()->addMinute()->toIso8601String(),
            ]),
            'http://yt.test/source/'.$secondId => Http::response([
                'stream_url' => 'https://r2.googlevideo.com/videoplayback?sig=secret',
                'mime_type' => 'video/mp4',
                'expires_at' => now()->addHour()->toIso8601String(),
            ]),
            'https://r1.googlevideo.com/*' => Http::response('first-source', 200),
            'https://r2.googlevideo.com/*' => Http::response('second-source', 200),
        ]);

        $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$firstId)
            ->assertOk();

        $firstHash = hash('sha256', $firstId);
        $this->assertFileExists($dir.'/'.$firstHash.'.mp4');
        $this->assertFileExists($dir.'/'.$firstHash.'.json');

        $staleTmp = $dir.'/.tmp-crashed-request';
        file_put_contents($staleTmp, 'partial');
        touch($staleTmp, time() - 3600);

        $orphanMp4 = $dir.'/orphan-without-meta.mp4';
        file_put_contents($orphanMp4, 'orphan');

        $deadHash = hash('sha256', 'deadartifact');
        file_put_contents($dir.'/'.$deadHash.'.mp4', 'dead');
        file_put_contents($dir.'/'.$deadHash.'.json', json_encode([
            'video_id' => 'deadartifact',
            'expires_at' => now()->subMinute()->toIso8601String(),
        ]));

        Carbon::setTestNow(now()->addMinutes(5));

        $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$secondId)
            ->assertOk();

        $this->assertFileDoesNotExist($dir.'/'.$firstHash.'.mp4');
        $this->assertFileDoesNotExist($dir.'/'.$firstHash.'.json');
        $this->assertFileDoesNotExist($staleTmp);
        $this->assertFileDoesNotExist($orphanMp4);
        $this->assertFileDoesNotExist($dir.'/'.$deadHash.'.mp4');
        $this->assertFileDoesNotExist($dir.'/'.$deadHash.'.json');

        $secondHash = hash('sha256', $secondId);
        $this->assertFileExists($dir.'/'.$secondHash.'.mp4');
        $this->assertFileExists($dir.'/'.$secondHash.'.json');
        $this->assertSame([], glob($dir.'/.tmp-*'));

        $this->flushHeaders();
        $goneUrl = URL::temporarySignedRoute(
            'room.playback.stream',
            now()->addHour(),
            ['videoId' => $firstId],
            false,
        );
        $gone = $this->getJson($goneUrl);
        $this->assertErrorEnvelope($gone, 404, 'not_found');
    }

    public function test_stream_rejects_invalid_expired_signatures_and_missing_artifacts_and_expires_artifacts(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-18 10:00:00'));

        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $dir = $this->configureMuxDir();
        $this->fakeFfmpeg('STREAM-MUX-OUTPUT');

        $videoId = 'dQw4w9WgXcQ';
        Http::fake([
            'http://yt.test/source/'.$videoId => Http::response([
                'stream_url' => 'https://r1.googlevideo.com/videoplayback?sig=secret',
                'mime_type' => 'video/mp4',
                'expires_at' => now()->addMinute()->toIso8601String(),
            ]),
            'https://r1.googlevideo.com/*' => Http::response('provider-source', 200),
        ]);

        $source = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);
        $source->assertOk();
        $streamPath = $source->json('stream_url');
        $this->flushHeaders();

        $ok = $this->get($streamPath);
        $ok->assertOk();
        $this->assertSame('STREAM-MUX-OUTPUT', $ok->streamedContent());

        $missingSignature = $this->getJson('/api/local/room/playback/stream/'.$videoId);
        $this->assertErrorEnvelope($missingSignature, 403, 'forbidden');

        $tampered = substr($streamPath, 0, -1).(str_ends_with($streamPath, 'a') ? 'b' : 'a');
        $badSignature = $this->getJson($tampered);
        $this->assertErrorEnvelope($badSignature, 403, 'forbidden');

        $expiredSignatureUrl = URL::temporarySignedRoute(
            'room.playback.stream',
            now()->subMinute(),
            ['videoId' => $videoId],
            false,
        );
        $expiredSignature = $this->getJson($expiredSignatureUrl);
        $this->assertErrorEnvelope($expiredSignature, 403, 'forbidden');

        $missingArtifactUrl = URL::temporarySignedRoute(
            'room.playback.stream',
            now()->addHour(),
            ['videoId' => 'abcdefghijk'],
            false,
        );
        $missingArtifact = $this->getJson($missingArtifactUrl);
        $this->assertErrorEnvelope($missingArtifact, 404, 'not_found');

        $invalidIdUrl = URL::temporarySignedRoute(
            'room.playback.stream',
            now()->addHour(),
            ['videoId' => 'short'],
            false,
        );
        $invalidId = $this->getJson($invalidIdUrl);
        $this->assertErrorEnvelope($invalidId, 404, 'not_found');

        Carbon::setTestNow(now()->addMinutes(5));

        $freshSignatureForExpiredArtifact = URL::temporarySignedRoute(
            'room.playback.stream',
            now()->addHour(),
            ['videoId' => $videoId],
            false,
        );
        $expiredArtifact = $this->getJson($freshSignatureForExpiredArtifact);
        $this->assertErrorEnvelope($expiredArtifact, 404, 'not_found');

        $hash = hash('sha256', $videoId);
        $this->assertFileDoesNotExist($dir.'/'.$hash.'.mp4');
        $this->assertFileDoesNotExist($dir.'/'.$hash.'.json');
    }

    public function test_source_downloads_clen_urls_with_chunked_range_queries(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $dir = $this->configureMuxDir();
        $this->fakeFfmpeg('CHUNKED-MUX-OUTPUT');
        $videoId = 'chunkclen01';
        $videoPayload = '0123456789abcdefghij';
        $audioPayload = 'ABCDEFGHIJKL';
        $queries = [];

        Http::fake([
            'http://yt.test/source/'.$videoId => Http::response([
                'mode' => 'adaptive',
                'video' => [
                    'url' => 'https://r1.googlevideo.com/videoplayback?itag=136&clen='.strlen($videoPayload).'&sig=secret',
                    'itag' => 136,
                    'mime_type' => 'video/mp4; codecs="avc1.4d401f"',
                ],
                'audio' => [
                    'url' => 'https://r2.googlevideo.com/videoplayback?itag=140&clen='.strlen($audioPayload).'&sig=secret',
                    'itag' => 140,
                    'mime_type' => 'audio/mp4; codecs="mp4a.40.2"',
                ],
                'expires_at' => now()->addHour()->toIso8601String(),
            ]),
            'https://r1.googlevideo.com/*' => function (ClientRequest $request) use (&$queries, $videoPayload) {
                $queries[] = $this->queryParams($request->url());

                return Http::response($videoPayload, 200, [
                    'Content-Type' => 'video/mp4',
                    'Content-Length' => (string) strlen($videoPayload),
                ]);
            },
            'https://r2.googlevideo.com/*' => function (ClientRequest $request) use (&$queries, $audioPayload) {
                $queries[] = $this->queryParams($request->url());

                return Http::response($audioPayload, 200, [
                    'Content-Type' => 'audio/mp4',
                    'Content-Length' => (string) strlen($audioPayload),
                ]);
            },
        ]);

        $response = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);

        $response->assertOk();
        $this->assertSame('CHUNKED-MUX-OUTPUT', file_get_contents($dir.'/'.hash('sha256', $videoId).'.mp4'));
        $this->assertSame([], glob($dir.'/.tmp-*'));
        $this->assertCount(2, $queries);
        $this->assertMatchesRegularExpression('/^[0-9a-f]{16}$/', $queries[0]['cpn']);
        $this->assertMatchesRegularExpression('/^[0-9a-f]{16}$/', $queries[1]['cpn']);
        $this->assertSame('0-19', $queries[0]['range']);
        $this->assertSame('0-11', $queries[1]['range']);
        Http::assertSentCount(3);
    }

    public function test_source_downloads_multi_chunk_clen_urls_in_order(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $dir = $this->configureMuxDir();
        $this->fakeFfmpeg('MULTI-CHUNK-MUX-OUTPUT');
        $videoId = 'chunkmulti1';
        $payload = str_repeat('v', 4194304).'tail!';
        $ranges = [];

        Http::fake([
            'http://yt.test/source/'.$videoId => Http::response([
                'stream_url' => 'https://r1.googlevideo.com/videoplayback?itag=22&clen='.strlen($payload).'&sig=secret',
                'mime_type' => 'video/mp4',
                'expires_at' => now()->addHour()->toIso8601String(),
            ]),
            'https://r1.googlevideo.com/*' => function (ClientRequest $request) use (&$ranges, $payload) {
                $query = $this->queryParams($request->url());
                $ranges[] = $query['range'];
                [$start, $end] = array_map('intval', explode('-', $query['range']));
                $slice = substr($payload, $start, $end - $start + 1);

                return Http::response($slice, 200, [
                    'Content-Type' => 'video/mp4',
                    'Content-Length' => (string) strlen($slice),
                ]);
            },
        ]);

        $response = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);

        $response->assertOk();
        $this->assertSame(['0-4194303', '4194304-4194308'], $ranges);
        $this->assertSame('MULTI-CHUNK-MUX-OUTPUT', file_get_contents($dir.'/'.hash('sha256', $videoId).'.mp4'));
        $this->assertSame([], glob($dir.'/.tmp-*'));
        Http::assertSentCount(3);
    }

    public function test_source_fails_closed_on_truncated_chunk_or_oversized_clen(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $dir = $this->configureMuxDir();
        $this->fakeFfmpeg();
        $videoId = 'chunkfail01';
        $future = now()->addHour()->toIso8601String();

        Http::fake([
            'http://yt.test/source/'.$videoId => Http::response([
                'stream_url' => 'https://r1.googlevideo.com/videoplayback?clen=20&sig=secret',
                'mime_type' => 'video/mp4',
                'expires_at' => $future,
            ]),
            'https://r1.googlevideo.com/*' => Http::response('0123456789', 200, ['Content-Length' => '10']),
        ]);

        $truncated = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);
        $this->assertErrorEnvelope($truncated, 503, 'stream_unavailable');
        $this->assertFileDoesNotExist($dir.'/'.hash('sha256', $videoId).'.mp4');
        $this->assertSame([], glob($dir.'/.tmp-*'));
        Http::assertSentCount(2);

        config(['youtube.mux.source_mb' => 1]);
        $oversizedId = 'chunkfail02';
        Http::fake([
            'http://yt.test/source/'.$oversizedId => Http::response([
                'stream_url' => 'https://r1.googlevideo.com/videoplayback?clen='.(1024 * 1024 + 1).'&sig=secret',
                'mime_type' => 'video/mp4',
                'expires_at' => $future,
            ]),
            'https://r1.googlevideo.com/*' => Http::response('never-requested', 200),
        ]);

        $oversized = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$oversizedId);
        $this->assertErrorEnvelope($oversized, 503, 'stream_unavailable');
        $this->assertFileDoesNotExist($dir.'/'.hash('sha256', $oversizedId).'.mp4');
        $this->assertSame([], glob($dir.'/.tmp-*'));
        Http::assertSentCount(1);
    }

    public function test_source_fails_closed_on_sidecar_errors_and_invalid_payloads(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $this->configureMuxDir();
        $this->fakeFfmpeg();

        $future = now()->addHour()->toIso8601String();
        $responses = [
            Http::response(['error' => 'source_failed'], 502),
            Http::response(['stream_url' => 'https://r1.googlevideo.com/videoplayback'], 200),
            Http::response([
                'mode' => 'adaptive',
                'video' => ['url' => 'https://r1.googlevideo.com/video'],
                'audio' => [],
                'expires_at' => $future,
            ], 200),
            Http::response([
                'mode' => 'adaptive',
                'audio' => ['url' => 'https://r2.googlevideo.com/audio'],
                'video' => ['url' => 'https://r1.googlevideo.com/video'],
                'expires_at' => now()->subMinute()->toIso8601String(),
            ], 200),
            Http::response([
                'stream_url' => 'https://r1.googlevideo.com/videoplayback',
                'expires_at' => 'not-a-date',
            ], 200),
            Http::response([
                'stream_url' => 'https://r1.googlevideo.com/videoplayback',
                'expires_at' => $future,
                'mode' => 'unknown',
            ], 200),
            Http::response('<html>not json</html>', 200, ['Content-Type' => 'text/html']),
        ];

        foreach ($responses as $index => $response) {
            $videoId = 'sidecase'.str_pad((string) $index, 3, '0', STR_PAD_LEFT);
            $this->assertSame(11, strlen($videoId));

            Http::fake(['http://yt.test/source/'.$videoId => $response]);
            $result = $this->withHeaders($headers)
                ->getJson('/api/local/room/playback/source/'.$videoId);

            $this->assertErrorEnvelope($result, 503, 'stream_unavailable');
            Http::assertSentCount(1);
        }

        $videoId = 'connectfail';
        $this->assertSame(11, strlen($videoId));
        Http::fake([
            'http://yt.test/source/'.$videoId => function () {
                throw new ConnectionException('sidecar down');
            },
        ]);
        $failed = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);
        $this->assertErrorEnvelope($failed, 503, 'stream_unavailable');
    }

    public function test_source_falls_back_to_ytdlp_when_sidecar_fails_and_keeps_response_shape(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $dir = $this->configureMuxDir();
        $this->fakeFfmpeg();
        $argsLog = $this->tempFile('ytdlp-args', '.log');
        $stubOutput = 'YTDLP-FALLBACK-MP4-BYTES';
        $this->fakeYtdlp($stubOutput, $argsLog);
        config([
            'youtube.ytdlp.enabled' => true,
            'youtube.mux.concurrency' => 1,
            'youtube.ytdlp.ttl_seconds' => 3600,
        ]);
        Log::spy();

        $videoId = 'dQw4w9WgXcQ';
        Http::fake([
            'http://yt.test/source/'.$videoId => Http::response(['error' => 'source_failed'], 502),
            '*' => Http::response('unexpected', 500),
        ]);

        $response = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);

        $response->assertOk();
        $payload = $response->json();
        $this->assertSame(['provider', 'stream_url', 'mime_type', 'expires_at'], array_keys($payload));
        $this->assertSame('youtubejs', $payload['provider']);
        $this->assertSame('video/mp4', $payload['mime_type']);
        $this->assertStringStartsWith(
            '/api/local/room/playback/stream/'.$videoId.'?',
            $payload['stream_url'],
        );
        $this->assertStringContainsString('signature=', $payload['stream_url']);
        $this->assertStringEndsWith('+07:00', $payload['expires_at']);
        $this->assertTrue(Carbon::parse($payload['expires_at'])->between(
            now()->addSeconds(3590),
            now()->addSeconds(3610),
        ));

        $hash = hash('sha256', $videoId);
        $artifactPath = $dir.'/'.$hash.'.mp4';
        $metaPath = $dir.'/'.$hash.'.json';
        $this->assertSame($stubOutput, file_get_contents($artifactPath));
        $this->assertSame(0600, fileperms($artifactPath) & 0777);
        $this->assertSame(0600, fileperms($metaPath) & 0777);

        $meta = json_decode(file_get_contents($metaPath), true, flags: JSON_THROW_ON_ERROR);
        $this->assertSame($videoId, $meta['video_id']);
        $this->assertSame(strlen($stubOutput), $meta['size']);
        $this->assertSame('video/mp4', $meta['mime_type']);
        $this->assertSame([], glob($dir.'/.tmp-*'));

        $args = file($argsLog, FILE_IGNORE_NEW_LINES);
        foreach ([
            '--no-config',
            '--no-playlist',
            '--no-warnings',
            '--no-progress',
            '--no-cache-dir',
            '--no-part',
        ] as $flag) {
            $this->assertContains($flag, $args);
        }

        $this->assertSame('15', $args[array_search('--socket-timeout', $args, true) + 1]);
        $this->assertSame('3', $args[array_search('--retries', $args, true) + 1]);
        $maxIndex = array_search('--max-filesize', $args, true);
        $this->assertNotFalse($maxIndex);
        $this->assertSame((string) (192 * 1024 * 1024), $args[$maxIndex + 1]);
        $matchIndex = array_search('--match-filter', $args, true);
        $this->assertNotFalse($matchIndex);
        $this->assertSame('duration <= 900', $args[$matchIndex + 1]);
        $formatIndex = array_search('-f', $args, true);
        $this->assertNotFalse($formatIndex);
        $this->assertSame('bv*[ext=mp4][height<=720]+ba[ext=m4a]/b[ext=mp4][height<=720]', $args[$formatIndex + 1]);
        $mergeIndex = array_search('--merge-output-format', $args, true);
        $this->assertNotFalse($mergeIndex);
        $this->assertSame('mp4', $args[$mergeIndex + 1]);
        $ffmpegIndex = array_search('--ffmpeg-location', $args, true);
        $this->assertNotFalse($ffmpegIndex);
        $this->assertSame(config('youtube.ffmpeg_path'), $args[$ffmpegIndex + 1]);
        $this->assertSame(count($args) - 1, array_search('--', $args, true) + 1);
        $this->assertSame('https://www.youtube.com/watch?v='.$videoId, $args[count($args) - 1]);

        Log::shouldHaveReceived('info')
            ->withArgs(function (string $message, array $context) use ($videoId, $stubOutput) {
                return $message === 'youtube.ytdlp'
                    && $context['video_id'] === $videoId
                    && $context['bytes'] === strlen($stubOutput)
                    && is_numeric($context['seconds']);
            })
            ->once();

        Http::assertSentCount(1);

        $this->flushHeaders();
        $stream = $this->get($payload['stream_url']);
        $stream->assertOk();
        $this->assertSame($stubOutput, $stream->streamedContent());
    }

    public function test_source_falls_back_to_ytdlp_when_sidecar_connection_fails(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $dir = $this->configureMuxDir();
        $this->fakeFfmpeg();
        $this->fakeYtdlp('YTDLP-AFTER-CONNECTION-ERROR');
        config(['youtube.ytdlp.enabled' => true]);

        $videoId = 'dQw4w9WgXcQ';
        Http::fake(function () {
            throw new ConnectionException('cURL error 28: Operation timed out');
        });

        $response = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);

        $response->assertOk();
        $response->assertJsonPath('provider', 'youtubejs');
        $this->assertSame(
            'YTDLP-AFTER-CONNECTION-ERROR',
            file_get_contents($dir.'/'.hash('sha256', $videoId).'.mp4'),
        );
    }

    public function test_source_falls_back_to_ytdlp_when_sidecar_mode_is_unknown(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $dir = $this->configureMuxDir();
        $this->fakeFfmpeg();
        $this->fakeYtdlp('YTDLP-AFTER-UNKNOWN-MODE');
        config(['youtube.ytdlp.enabled' => true]);

        $videoId = 'dQw4w9WgXcQ';
        Http::fake([
            'http://yt.test/source/'.$videoId => Http::response([
                'mode' => 'live',
                'stream_url' => 'https://r1.googlevideo.com/videoplayback?sig=secret',
                'mime_type' => 'video/mp4',
                'expires_at' => now()->addHour()->toIso8601String(),
            ]),
        ]);

        $response = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);

        $response->assertOk();
        $response->assertJsonPath('provider', 'youtubejs');
        $this->assertSame(
            'YTDLP-AFTER-UNKNOWN-MODE',
            file_get_contents($dir.'/'.hash('sha256', $videoId).'.mp4'),
        );
        Http::assertSentCount(1);
    }

    public function test_source_falls_back_to_ytdlp_when_provider_download_fails_in_single_slot(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $dir = $this->configureMuxDir();
        $this->fakeFfmpeg();
        $this->fakeYtdlp('YTDLP-AFTER-403');
        // Concurrency 1: fallback runs inside ensure()'s held slot and must not acquire again.
        config(['youtube.ytdlp.enabled' => true, 'youtube.mux.concurrency' => 1]);

        $videoId = 'dQw4w9WgXcQ';
        Http::fake([
            'http://yt.test/source/'.$videoId => Http::response([
                'stream_url' => 'https://r1.googlevideo.com/videoplayback?sig=secret',
                'mime_type' => 'video/mp4',
                'expires_at' => now()->addHour()->toIso8601String(),
            ]),
            'https://r1.googlevideo.com/*' => Http::response('', 403),
        ]);

        $response = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);

        $response->assertOk();
        $response->assertJsonPath('provider', 'youtubejs');
        $this->assertSame('YTDLP-AFTER-403', file_get_contents($dir.'/'.hash('sha256', $videoId).'.mp4'));
        $this->assertSame([], glob($dir.'/.tmp-*'));
        Http::assertSentCount(2);
    }

    public function test_source_falls_back_to_ytdlp_when_mux_fails(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $dir = $this->configureMuxDir();
        $this->fakeFfmpeg('PARTIAL', exitCode: 1);
        $this->fakeYtdlp('YTDLP-AFTER-MUX-FAIL');
        config(['youtube.ytdlp.enabled' => true]);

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
        $this->assertSame('YTDLP-AFTER-MUX-FAIL', file_get_contents($dir.'/'.hash('sha256', $videoId).'.mp4'));
        $this->assertSame([], glob($dir.'/.tmp-*'));
        Http::assertSentCount(2);
    }

    public function test_source_fails_closed_when_ytdlp_exits_nonzero_and_logs_truncated_stderr(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $dir = $this->configureMuxDir();
        $this->fakeFfmpeg();
        $this->fakeYtdlp('PARTIAL-YTDLP', exitCode: 1, stderr: str_repeat('e', 700));
        config(['youtube.ytdlp.enabled' => true]);
        Log::spy();

        $videoId = 'dQw4w9WgXcQ';
        Http::fake([
            'http://yt.test/source/'.$videoId => Http::response(['error' => 'source_failed'], 502),
        ]);

        $response = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);

        $this->assertErrorEnvelope($response, 503, 'stream_unavailable');
        $hash = hash('sha256', $videoId);
        $this->assertFileDoesNotExist($dir.'/'.$hash.'.mp4');
        $this->assertFileDoesNotExist($dir.'/'.$hash.'.json');
        $this->assertSame([], glob($dir.'/.tmp-*'));

        Log::shouldHaveReceived('warning')
            ->withArgs(function (string $message, array $context) use ($videoId) {
                return $message === 'youtube.ytdlp.failed'
                    && $context['video_id'] === $videoId
                    && $context['reason'] === 'exit_nonzero'
                    && $context['exit_code'] === 1
                    && strlen($context['stderr']) === 500;
            })
            ->once();
    }

    public function test_source_fails_closed_when_ytdlp_times_out(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $dir = $this->configureMuxDir();
        $this->fakeFfmpeg();
        $this->fakeYtdlp(prelude: 'exec sleep 5');
        config(['youtube.ytdlp.enabled' => true, 'youtube.ytdlp.timeout' => 1]);

        $videoId = 'abcdefghijk';
        Http::fake([
            'http://yt.test/source/'.$videoId => Http::response(['error' => 'source_failed'], 502),
        ]);

        $startedAt = microtime(true);
        $response = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);
        $elapsed = microtime(true) - $startedAt;

        $this->assertErrorEnvelope($response, 503, 'stream_unavailable');
        $this->assertLessThan(4.0, $elapsed);
        $this->assertFileDoesNotExist($dir.'/'.hash('sha256', $videoId).'.mp4');
        $this->assertSame([], glob($dir.'/.tmp-*'));
    }

    public function test_source_ytdlp_disabled_returns_503_without_invoking_binary(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $dir = $this->configureMuxDir();
        $this->fakeFfmpeg();
        $argsLog = $this->tempFile('ytdlp-args', '.log');
        $this->fakeYtdlp('SHOULD-NOT-RUN', $argsLog);
        config(['youtube.ytdlp.enabled' => false]);

        $videoId = 'dQw4w9WgXcQ';
        Http::fake([
            'http://yt.test/source/'.$videoId => Http::response(['error' => 'source_failed'], 502),
        ]);

        $response = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);

        $this->assertErrorEnvelope($response, 503, 'stream_unavailable');
        $this->assertFileDoesNotExist($argsLog);
        $this->assertFileDoesNotExist($dir.'/'.hash('sha256', $videoId).'.mp4');
    }

    public function test_source_direct_path_success_does_not_invoke_ytdlp(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $dir = $this->configureMuxDir();
        $argsLog = $this->tempFile('ytdlp-args', '.log');
        $this->fakeFfmpeg('DIRECT-MUX-OUTPUT');
        $this->fakeYtdlp('SHOULD-NOT-RUN', $argsLog);
        config(['youtube.ytdlp.enabled' => true]);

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
        $this->assertSame('DIRECT-MUX-OUTPUT', file_get_contents($dir.'/'.hash('sha256', $videoId).'.mp4'));
        $this->assertFileDoesNotExist($argsLog);
    }

    public function test_source_ytdlp_max_filesize_exceeded_fails_closed(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $dir = $this->configureMuxDir();
        $this->fakeFfmpeg();
        $argsLog = $this->tempFile('ytdlp-args', '.log');
        $this->fakeYtdlp(str_repeat('x', 1024 * 1024 + 1), $argsLog);
        config(['youtube.ytdlp.enabled' => true, 'youtube.ytdlp.max_mb' => 1]);

        $videoId = 'dQw4w9WgXcQ';
        Http::fake([
            'http://yt.test/source/'.$videoId => Http::response(['error' => 'source_failed'], 502),
        ]);

        $response = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);

        $this->assertErrorEnvelope($response, 503, 'stream_unavailable');
        $hash = hash('sha256', $videoId);
        $this->assertFileDoesNotExist($dir.'/'.$hash.'.mp4');
        $this->assertFileDoesNotExist($dir.'/'.$hash.'.json');
        $this->assertSame([], glob($dir.'/.tmp-*'));

        $args = file($argsLog, FILE_IGNORE_NEW_LINES);
        $maxIndex = array_search('--max-filesize', $args, true);
        $this->assertNotFalse($maxIndex);
        $this->assertSame((string) (1024 * 1024), $args[$maxIndex + 1]);
    }

    public function test_source_ssrf_validation_failure_does_not_fall_back_to_ytdlp(): void
    {
        $headers = $this->roomClientHeaders();
        $this->enableSource();
        $this->configureMuxDir();
        $this->fakeFfmpeg();
        $argsLog = $this->tempFile('ytdlp-args', '.log');
        $this->fakeYtdlp('SHOULD-NOT-RUN', $argsLog);
        config(['youtube.ytdlp.enabled' => true]);

        $videoId = 'dQw4w9WgXcQ';
        Http::fake([
            'http://yt.test/source/'.$videoId => Http::response([
                'stream_url' => 'https://evil.example.com/videoplayback',
                'mime_type' => 'video/mp4',
                'expires_at' => now()->addHour()->toIso8601String(),
            ]),
        ]);

        $response = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/'.$videoId);

        $this->assertErrorEnvelope($response, 503, 'stream_unavailable');
        $this->assertFileDoesNotExist($argsLog);
        Http::assertSentCount(1);
    }

    public function test_source_stream_pipeline_disabled_does_not_fall_back_to_ytdlp(): void
    {
        $headers = $this->roomClientHeaders();
        $this->configureMuxDir();
        $this->fakeFfmpeg();
        $argsLog = $this->tempFile('ytdlp-args', '.log');
        $this->fakeYtdlp('SHOULD-NOT-RUN', $argsLog);
        config([
            'youtube.stream_enabled' => false,
            'youtube.source_url' => 'http://yt.test',
            'youtube.ytdlp.enabled' => true,
        ]);

        $response = $this->withHeaders($headers)
            ->getJson('/api/local/room/playback/source/dQw4w9WgXcQ');

        $this->assertErrorEnvelope($response, 503, 'stream_unavailable');
        $this->assertFileDoesNotExist($argsLog);
    }

    private function enableSource(): void
    {
        config([
            'youtube.stream_enabled' => true,
            'youtube.source_url' => 'http://yt.test',
        ]);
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

    /**
     * @return array<string, string>
     */
    private function queryParams(string $url): array
    {
        $query = parse_url($url, PHP_URL_QUERY);
        $params = [];

        if (is_string($query)) {
            parse_str($query, $params);
        }

        return array_map(static fn ($value) => is_string($value) ? $value : '', $params);
    }

    private function removeDirectory(string $dir): void
    {
        if (! is_dir($dir)) {
            return;
        }

        $entries = scandir($dir) ?: [];

        foreach ($entries as $entry) {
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
