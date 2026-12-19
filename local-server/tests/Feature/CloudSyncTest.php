<?php

namespace Tests\Feature;

use App\Models\CloudSyncOutbox;
use App\Models\LocalAuditLog;
use App\Models\SiteLicenseCache;
use App\Services\CloudSyncService;
use App\Services\LicenseService;
use Illuminate\Http\Client\Request as ClientRequest;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class CloudSyncTest extends TestCase
{
    public function test_license_refresh_command_success_resets_offline_counter_and_stores_document(): void
    {
        $this->installLicense([], 8);
        $this->assertSame('suspended', app(LicenseService::class)->info()['status']);

        $doc = $this->signedLicenseDocument(['max_rooms' => 7, 'site_name' => 'Cloud Site']);
        Http::fake([
            'http://cloud.test/api/cloud/sites/test-site/license' => Http::response(['license' => $doc], 200),
        ]);

        $this->artisan('license:refresh')->assertExitCode(0);

        Http::assertSent(fn (ClientRequest $request) => $request->url() === 'http://cloud.test/api/cloud/sites/test-site/license'
            && $request->method() === 'GET'
            && $request->hasHeader('X-Site-Token', 'site-token'));

        $cache = SiteLicenseCache::query()->firstOrFail();
        $this->assertSame(7, (int) $cache->max_rooms);
        $this->assertSame(0, (int) $cache->offline_days_count);

        $info = app(LicenseService::class)->info();
        $this->assertSame('active', $info['status']);
        $this->assertSame(7, $info['max_rooms']);
        $this->assertSame(0, $info['offline_days_count']);
    }

    public function test_license_refresh_command_failure_keeps_existing_cache(): void
    {
        $this->installLicense(['max_rooms' => 2], 2);

        Http::fake([
            'http://cloud.test/api/cloud/sites/test-site/license' => Http::response(['message' => 'down'], 500),
        ]);

        $this->artisan('license:refresh')->assertExitCode(1);

        $info = app(LicenseService::class)->info();
        $this->assertSame(2, $info['max_rooms']);
        $this->assertSame(2, $info['offline_days_count']);
        $this->assertSame('active', $info['status']);
    }

    public function test_cloud_sync_unconfigured_sends_nothing_and_exits_successfully(): void
    {
        config([
            'services.cloud.url' => '',
            'services.cloud.token' => '',
            'services.cloud.site_code' => '',
        ]);
        Http::fake();

        $this->artisan('cloud:sync')->assertExitCode(0);

        Http::assertNothingSent();
        $this->assertSame(0, CloudSyncOutbox::query()->count());
    }

    public function test_cloud_sync_delivers_heartbeat_telemetry_stores_license_and_marks_audit_synced(): void
    {
        $this->travelTo(now()->startOfDay()->addHours(10));
        $this->installLicense();
        $log = LocalAuditLog::create([
            'action' => 'test.event',
            'actor_name' => 'system',
            'details_json' => ['x' => 1],
        ]);

        $doc = $this->signedLicenseDocument(['max_rooms' => 8, 'site_name' => 'Cloud Site']);
        Http::fake([
            'http://cloud.test/api/cloud/sites/test-site/heartbeat' => Http::response([
                'license' => $doc,
                'site' => ['name' => 'Cloud Site'],
            ], 200),
            'http://cloud.test/api/cloud/telemetry/sync' => Http::response(['ok' => true], 200),
        ]);

        $this->artisan('cloud:sync')->assertExitCode(0);

        Http::assertSent(function (ClientRequest $request) {
            $data = $request->data();

            return $request->url() === 'http://cloud.test/api/cloud/sites/test-site/heartbeat'
                && $request->method() === 'POST'
                && $request->hasHeader('X-Site-Token', 'site-token')
                && isset($data['active_rooms_count'])
                && ($data['server_online'] ?? null) === true
                && array_key_exists('daily_revenue_summary', $data);
        });

        Http::assertSent(function (ClientRequest $request) use ($log) {
            $data = $request->data();

            return $request->url() === 'http://cloud.test/api/cloud/telemetry/sync'
                && $request->method() === 'POST'
                && $request->hasHeader('X-Site-Token', 'site-token')
                && ($data['site_code'] ?? null) === 'test-site'
                && isset($data['telemetry'])
                && ($data['audit_logs'][0]['id'] ?? null) === $log->id
                && ($data['audit_logs'][0]['action'] ?? null) === 'test.event';
        });

        Http::assertSentCount(2);

        $info = app(LicenseService::class)->info();
        $this->assertSame(8, $info['max_rooms']);
        $this->assertSame('active', $info['status']);
        $this->assertSame(0, $info['offline_days_count']);

        $log->refresh();
        $this->assertNotNull($log->synced_to_cloud_at);
        $this->assertSame(2, CloudSyncOutbox::query()->whereNotNull('sent_at')->count());
        $this->assertSame(0, CloudSyncOutbox::query()->whereNull('sent_at')->count());
    }

    public function test_outbox_failures_backoff_exponentially_and_retry_once_due(): void
    {
        $base = now()->startOfDay()->addHours(10);
        $this->travelTo($base);

        $item = CloudSyncOutbox::create([
            'type' => 'heartbeat',
            'payload_json' => ['telemetry' => ['server_online' => true]],
            'attempts' => 0,
            'available_at' => now(),
        ]);

        Http::fakeSequence()
            ->push(['message' => 'down'], 500)
            ->push(['message' => 'down'], 500)
            ->push(['ok' => true], 200);

        $first = app(CloudSyncService::class)->flush();
        $this->assertSame(['sent' => 0, 'failed' => 1], $first);

        $item->refresh();
        $this->assertSame(1, (int) $item->attempts);
        $this->assertNull($item->sent_at);
        $this->assertNotNull($item->last_error);
        $this->assertStringContainsString('500', (string) $item->last_error);
        $this->assertTrue($item->available_at->equalTo($base->copy()->addSeconds(60)));

        $skipped = app(CloudSyncService::class)->flush();
        $this->assertSame(['sent' => 0, 'failed' => 0], $skipped);

        $this->travelTo($base->copy()->addSeconds(61));
        $second = app(CloudSyncService::class)->flush();
        $this->assertSame(['sent' => 0, 'failed' => 1], $second);

        $item->refresh();
        $this->assertSame(2, (int) $item->attempts);
        $this->assertTrue($item->available_at->equalTo($base->copy()->addSeconds(61 + 120)));

        $this->travelTo($base->copy()->addSeconds(61 + 121));
        $third = app(CloudSyncService::class)->flush();
        $this->assertSame(['sent' => 1, 'failed' => 0], $third);

        $item->refresh();
        $this->assertNotNull($item->sent_at);
        $this->assertSame(3, (int) $item->attempts);
        $this->assertNull($item->last_error);
    }
}
