<?php

namespace Tests\Feature;

use App\Exceptions\ApiException;
use App\Models\SiteLicenseCache;
use App\Services\LicenseService;
use Illuminate\Http\Client\Request as ClientRequest;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class LicenseTest extends TestCase
{
    public function test_license_endpoint_returns_license_info_shape(): void
    {
        $this->installLicense(['max_rooms' => 4]);
        $owner = $this->makeOwner();

        $response = $this->withHeaders($this->apiHeaders($owner))->getJson('/api/local/license');

        $response->assertOk();
        $response->assertJsonStructure([
            'site_code', 'site_name', 'status', 'max_rooms',
            'issued_at', 'expires_at', 'offline_grace_days', 'offline_days_count',
            'last_verified_online_at', 'can_start_session', 'can_extend_session',
        ]);
        $response->assertJsonPath('site_code', 'test-site');
        $response->assertJsonPath('status', LicenseService::STATUS_ACTIVE);
        $response->assertJsonPath('max_rooms', 4);
        $response->assertJsonPath('offline_grace_days', 7);
        $response->assertJsonPath('offline_days_count', 0);
        $response->assertJsonPath('can_start_session', true);
        $response->assertJsonPath('can_extend_session', true);
        $response->assertJsonMissingPath('data');
        $this->assertStringEndsWith('+07:00', $response->json('expires_at'));
    }

    public function test_offline_grace_policy_thresholds(): void
    {
        $license = app(LicenseService::class);

        foreach ([0 => 'active', 4 => 'active', 5 => 'grace_period', 6 => 'grace_period', 7 => 'suspended'] as $days => $expected) {
            $this->installLicense([], $days);
            $info = $license->info();

            $this->assertSame($expected, $info['status'], "offline day {$days}");
            $this->assertSame($days, $info['offline_days_count']);
            $this->assertSame($days < 7, $info['can_start_session'], "can start on day {$days}");
        }
    }

    public function test_start_session_allowed_in_grace_and_blocked_when_offline_week(): void
    {
        $owner = $this->makeOwner();
        $room = $this->makeRoom();
        $headers = $this->apiHeaders($owner);

        $this->installLicense([], 5);
        $first = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $first->assertCreated();

        $room2 = $this->makeRoom();
        $this->installLicense([], 7);
        $second = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room2->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($second, 403, 'license_suspended');
    }

    public function test_suspended_payload_blocks_start_and_presents_status(): void
    {
        $this->installLicense(['status' => 'suspended']);
        $owner = $this->makeOwner();
        $room = $this->makeRoom();

        $info = $this->withHeaders($this->apiHeaders($owner))->getJson('/api/local/license');
        $info->assertOk();
        $info->assertJsonPath('status', 'suspended');
        $info->assertJsonPath('can_start_session', false);
        $info->assertJsonPath('can_extend_session', false);

        $start = $this->withHeaders($this->apiHeaders($owner))->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($start, 403, 'license_suspended');
    }

    public function test_cancelled_payload_blocks_start(): void
    {
        $this->installLicense(['status' => 'cancelled']);
        $owner = $this->makeOwner();
        $room = $this->makeRoom();

        $info = $this->withHeaders($this->apiHeaders($owner))->getJson('/api/local/license');
        $info->assertJsonPath('status', 'cancelled');
        $info->assertJsonPath('can_start_session', false);

        $start = $this->withHeaders($this->apiHeaders($owner))->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($start, 403, 'license_suspended');
    }

    public function test_expired_payload_or_past_expiry_blocks_start_with_license_expired(): void
    {
        $owner = $this->makeOwner();
        $room = $this->makeRoom();
        $headers = $this->apiHeaders($owner);

        $this->installLicense(['status' => 'expired']);
        $info = $this->withHeaders($headers)->getJson('/api/local/license');
        $info->assertJsonPath('status', 'expired');
        $info->assertJsonPath('can_start_session', false);

        $start = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($start, 403, 'license_expired');

        $this->installLicense([
            'status' => 'active',
            'issued_at' => now()->subDays(40)->toIso8601String(),
            'expires_at' => now()->subDay()->toIso8601String(),
        ]);
        $expired = app(LicenseService::class)->info();
        $this->assertSame('expired', $expired['status']);
        $this->assertFalse($expired['can_start_session']);
    }

    public function test_invalid_signature_and_site_mismatch_are_rejected(): void
    {
        $owner = $this->makeOwner();
        $room = $this->makeRoom();
        $headers = $this->apiHeaders($owner);

        $this->installLicense();
        $cache = SiteLicenseCache::query()->first();
        $cache->forceFill(['signature' => base64_encode(random_bytes(64))])->save();

        $info = $this->withHeaders($headers)->getJson('/api/local/license');
        $info->assertJsonPath('status', 'expired');
        $info->assertJsonPath('can_start_session', false);

        $start = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($start, 403, 'license_invalid');

        $foreign = $this->signedLicenseDocument(['site_code' => 'other-site']);
        try {
            app(LicenseService::class)->storeDocument($foreign);
            $this->fail('Expected site_code mismatch to be rejected.');
        } catch (ApiException $e) {
            $this->assertSame('license_invalid', $e->errorCode);
            $this->assertSame(403, $e->status);
        }
    }

    public function test_store_document_rejects_tampered_payload_and_missing_signature(): void
    {
        $license = app(LicenseService::class);
        $document = $this->signedLicenseDocument();
        $document['payload']['max_rooms'] = 999;

        try {
            $license->storeDocument($document);
            $this->fail('Expected tampered payload to be rejected.');
        } catch (ApiException $e) {
            $this->assertSame('license_invalid', $e->errorCode);
        }

        try {
            $license->storeDocument(['payload' => $this->licensePayload()]);
            $this->fail('Expected missing signature to be rejected.');
        } catch (ApiException $e) {
            $this->assertSame('license_invalid', $e->errorCode);
        }
    }

    public function test_missing_license_cache_is_invalid_and_blocks_start(): void
    {
        $owner = $this->makeOwner();
        $room = $this->makeRoom();

        $info = $this->withHeaders($this->apiHeaders($owner))->getJson('/api/local/license');
        $info->assertOk();
        $info->assertJsonPath('status', 'expired');
        $info->assertJsonPath('can_start_session', false);

        $start = $this->withHeaders($this->apiHeaders($owner))->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($start, 403, 'license_invalid');
    }

    public function test_session_end_is_allowed_while_license_suspended(): void
    {
        $this->installLicense();
        $owner = $this->makeOwner();
        $room = $this->makeRoom();
        $headers = $this->apiHeaders($owner);

        $start = $this->withHeaders($headers)->postJson('/api/local/sessions/start', [
            'room_id' => $room->id,
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $start->assertCreated();
        $sessionId = $start->json('session.id');

        $this->installLicense(['status' => 'suspended']);

        $extend = $this->withHeaders($headers)->postJson("/api/local/sessions/{$sessionId}/extend", [
            'duration_minutes' => 60,
            'payment_method' => 'transfer',
        ]);
        $this->assertErrorEnvelope($extend, 403, 'license_suspended');

        $end = $this->withHeaders($headers)->postJson("/api/local/sessions/{$sessionId}/end", []);
        $end->assertOk();
        $end->assertJsonPath('session.status', 'ended');
        $end->assertJsonPath('session.is_prepaid', true);
        $end->assertJsonMissingPath('transaction');
    }

    public function test_owner_refresh_fetches_signed_license_and_resets_offline_counter(): void
    {
        $this->installLicense([], 8);
        $owner = $this->makeOwner();
        $document = $this->signedLicenseDocument(['max_rooms' => 9]);

        Http::fake([
            'http://cloud.test/api/cloud/sites/test-site/license' => Http::response([
                'license' => $document,
            ], 200),
        ]);

        $response = $this->withHeaders($this->apiHeaders($owner))->postJson('/api/local/license/refresh');

        $response->assertOk();
        $response->assertJsonPath('status', 'active');
        $response->assertJsonPath('max_rooms', 9);
        $response->assertJsonPath('offline_days_count', 0);
        $response->assertJsonPath('can_start_session', true);

        Http::assertSent(function (ClientRequest $request) {
            return $request->url() === 'http://cloud.test/api/cloud/sites/test-site/license'
                && $request->hasHeader('X-Site-Token', 'site-token')
                && $request->method() === 'GET';
        });
    }

    public function test_refresh_failure_keeps_cached_license_and_returns_503(): void
    {
        $this->installLicense(['max_rooms' => 3], 2);
        $owner = $this->makeOwner();
        Http::fake([
            'http://cloud.test/api/cloud/sites/test-site/license' => Http::response(['message' => 'down'], 500),
        ]);

        $response = $this->withHeaders($this->apiHeaders($owner))->postJson('/api/local/license/refresh');

        $this->assertErrorEnvelope($response, 503, 'license_refresh_failed');

        $info = app(LicenseService::class)->info();
        $this->assertSame('active', $info['status']);
        $this->assertSame(3, $info['max_rooms']);
        $this->assertSame(2, $info['offline_days_count']);
    }

    public function test_refresh_with_invalid_cloud_signature_returns_license_invalid_and_keeps_cache(): void
    {
        $this->installLicense(['max_rooms' => 3]);
        $owner = $this->makeOwner();
        $document = $this->signedLicenseDocument();
        $document['signature'] = base64_encode(random_bytes(64));

        Http::fake([
            'http://cloud.test/api/cloud/sites/test-site/license' => Http::response(['license' => $document], 200),
        ]);

        $response = $this->withHeaders($this->apiHeaders($owner))->postJson('/api/local/license/refresh');
        $this->assertErrorEnvelope($response, 403, 'license_invalid');
        $this->assertSame(3, app(LicenseService::class)->info()['max_rooms']);
    }

    public function test_cashier_cannot_refresh_license(): void
    {
        $this->installLicense();
        $cashier = $this->makeCashier();

        $response = $this->withHeaders($this->apiHeaders($cashier))->postJson('/api/local/license/refresh');
        $this->assertErrorEnvelope($response, 403, 'forbidden');
    }

    public function test_health_endpoint_public_shape(): void
    {
        $this->installLicense();

        $response = $this->getJson('/api/local/health');

        $response->assertOk();
        $response->assertJson([
            'service' => 'local-server',
            'status' => 'ok',
            'database' => true,
            'cache' => true,
            'license_status' => 'active',
            'license_can_start_session' => true,
            'version' => '1.0.0',
            'error' => null,
        ]);
        $response->assertJsonMissingPath('data');
        $response->assertHeader('X-Request-Id');
        $response->assertHeader('X-Server-Time');
    }

    public function test_health_reports_invalid_license_without_degrading_health(): void
    {
        $response = $this->getJson('/api/local/health');

        $response->assertOk();
        $response->assertJsonPath('status', 'ok');
        $response->assertJsonPath('license_status', 'expired');
        $response->assertJsonPath('license_can_start_session', false);
    }
}
