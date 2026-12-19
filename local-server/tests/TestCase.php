<?php

namespace Tests;

use App\Models\Device;
use App\Models\Room;
use App\Models\RoomType;
use App\Models\SiteBranding;
use App\Models\SiteLicenseCache;
use App\Models\User;
use App\Services\LicenseService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;

abstract class TestCase extends BaseTestCase
{
    use RefreshDatabase;

    protected string $licenseSecretKey;

    protected string $licensePublicKey;

    protected function setUp(): void
    {
        parent::setUp();

        $keypair = sodium_crypto_sign_keypair();
        $this->licensePublicKey = sodium_crypto_sign_publickey($keypair);
        $this->licenseSecretKey = sodium_crypto_sign_secretkey($keypair);

        config([
            'services.license.public_key' => base64_encode($this->licensePublicKey),
            'services.cloud.site_code' => 'test-site',
            'services.cloud.url' => 'http://cloud.test',
            'services.cloud.token' => 'site-token',
            'services.pairing.ttl_minutes' => 10,
            'app.url' => 'https://local.test',
        ]);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();

        parent::tearDown();
    }

    public function call($method, $uri, $parameters = [], $cookies = [], $files = [], $server = [], $content = null)
    {
        $this->app['auth']->forgetGuards();

        try {
            return parent::call($method, $uri, $parameters, $cookies, $files, $server, $content);
        } finally {
            $this->flushHeaders();
        }
    }

    public function withHeaders(array $headers)
    {
        $this->flushHeaders();

        return parent::withHeaders($headers);
    }

    protected function licensePayload(array $overrides = []): array
    {
        return array_merge([
            'license_id' => (string) Str::uuid(),
            'site_id' => (string) Str::uuid(),
            'site_code' => 'test-site',
            'site_name' => 'Karaoke Test',
            'max_rooms' => 6,
            'status' => 'active',
            'issued_at' => now()->subDay()->toIso8601String(),
            'expires_at' => now()->addDays(30)->toIso8601String(),
            'offline_grace_days' => 7,
            'features' => [],
            'version' => 1,
        ], $overrides);
    }

    protected function signedLicenseDocument(array $overrides = [], ?string $secretKey = null): array
    {
        $payload = $this->licensePayload($overrides);
        $canonical = app(LicenseService::class)->canonicalJson($payload);
        $signature = sodium_crypto_sign_detached($canonical, $secretKey ?? $this->licenseSecretKey);

        return [
            'id' => $payload['license_id'],
            'payload' => $payload,
            'signature' => base64_encode($signature),
            'issued_at' => $payload['issued_at'],
            'expires_at' => $payload['expires_at'],
            'status' => $payload['status'],
        ];
    }

    protected function installLicense(array $overrides = [], int $offlineDays = 0): SiteLicenseCache
    {
        $document = $this->signedLicenseDocument($overrides);
        $cache = app(LicenseService::class)->storeDocument($document);

        if ($offlineDays > 0) {
            $cache->forceFill(['last_verified_online_at' => now()->subDays($offlineDays)])->save();
            $cache->refresh();
        }

        return $cache;
    }

    protected function makeOwner(array $attributes = []): User
    {
        return User::create(array_merge([
            'name' => 'Owner Test',
            'email' => 'owner-'.Str::lower(Str::random(8)).'@karaoke.local',
            'password' => Hash::make('password'),
            'role' => User::ROLE_OWNER,
            'is_active' => true,
        ], $attributes));
    }

    protected function makeCashier(array $attributes = []): User
    {
        return User::create(array_merge([
            'name' => 'Kasir Test',
            'email' => 'kasir-'.Str::lower(Str::random(8)).'@karaoke.local',
            'password' => Hash::make('password'),
            'role' => User::ROLE_CASHIER,
            'is_active' => true,
        ], $attributes));
    }

    protected function makeRoomType(array $attributes = []): RoomType
    {
        return RoomType::create(array_merge([
            'name' => 'Tipe '.Str::upper(Str::random(5)),
            'hourly_rate' => 75000,
            'description' => 'Ruangan standar',
        ], $attributes));
    }

    protected function makeRoom(array $attributes = []): Room
    {
        $type = $this->makeRoomType();

        return Room::create(array_merge([
            'name' => 'Ruang '.Str::upper(Str::random(5)),
            'room_type_id' => $type->id,
            'hourly_rate' => 75000,
            'status' => Room::STATUS_AVAILABLE,
            'is_tablet_locked' => false,
        ], $attributes));
    }

    protected function makeDeviceToken(Room $room, string $type = Device::TYPE_TABLET): string
    {
        $plain = 'dev_'.Str::random(48);

        Device::query()->updateOrCreate(
            ['room_id' => $room->id, 'device_type' => $type],
            [
                'device_token_hash' => hash('sha256', $plain),
                'paired_at' => now(),
                'last_seen_at' => now(),
            ],
        );

        return $plain;
    }

    protected function makeActiveSession(Room $room, ?User $cashier = null, int $minutes = 60): \App\Models\KaraokeSession
    {
        $cashier ??= $this->makeCashier();
        $startedAt = now();
        $room->update(['status' => Room::STATUS_OCCUPIED]);

        return \App\Models\KaraokeSession::create([
            'room_id' => $room->id,
            'cashier_id' => $cashier->id,
            'status' => \App\Models\KaraokeSession::STATUS_ACTIVE,
            'duration_minutes' => $minutes,
            'rate_per_hour' => (int) $room->hourly_rate,
            'started_at' => $startedAt,
            'scheduled_end_at' => $startedAt->copy()->addMinutes($minutes),
            'total_amount' => 0,
        ]);
    }

    protected function setBranding(array $attributes = []): SiteBranding
    {
        $branding = SiteBranding::query()->first() ?? new SiteBranding([
            'site_name' => 'Karaoke Test',
            'logo_type' => 'image',
        ]);

        $branding->fill(array_merge(['site_name' => 'Karaoke Test'], $attributes))->save();

        return $branding;
    }

    protected function tokenFor(User $user): string
    {
        return $user->createToken('test')->plainTextToken;
    }

    protected function apiHeaders(User $user, array $extra = []): array
    {
        return array_merge([
            'Authorization' => 'Bearer '.$this->tokenFor($user),
            'Accept' => 'application/json',
        ], $extra);
    }

    protected function deviceHeaders(string $deviceToken, array $extra = []): array
    {
        return array_merge([
            'Authorization' => 'Bearer '.$deviceToken,
            'Accept' => 'application/json',
        ], $extra);
    }

    protected function assertErrorEnvelope(TestResponse $response, int $status, string $code): void
    {
        $response->assertStatus($status);
        $response->assertJsonPath('success', false);
        $response->assertJsonPath('code', $code);
        $response->assertJsonPath('error.code', $code);
        $response->assertJsonStructure([
            'success',
            'code',
            'message',
            'errors',
            'error' => ['code', 'message', 'details'],
            'meta' => ['request_id', 'server_time'],
        ]);
        $response->assertHeader('X-Request-Id');
        $response->assertHeader('X-Server-Time');
    }
}
