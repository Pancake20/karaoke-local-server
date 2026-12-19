<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\SiteBranding;
use App\Models\SiteLicenseCache;
use Illuminate\Support\Carbon;
use Throwable;

class LicenseService
{
    public const STATUS_TRIAL = 'trial';

    public const STATUS_ACTIVE = 'active';

    public const STATUS_GRACE = 'grace_period';

    public const STATUS_EXPIRED = 'expired';

    public const STATUS_SUSPENDED = 'suspended';

    public const STATUS_CANCELLED = 'cancelled';

    public const STATUS_INVALID = 'invalid';

    public const WARNING_AFTER_DAYS = 5;

    public function __construct(protected CloudClient $cloud) {}

    public function cache(): ?SiteLicenseCache
    {
        return SiteLicenseCache::query()->orderByDesc('updated_at')->first();
    }

    /**
     * Canonical JSON per contract: keys sorted, unescaped slashes/unicode.
     */
    public function canonicalJson(array $payload): string
    {
        return json_encode(
            $this->sortKeys($payload),
            JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR
        );
    }

    public function decodePublicKey(): ?string
    {
        $configured = trim((string) config('services.license.public_key', ''));

        if ($configured === '') {
            return null;
        }

        $decoded = base64_decode($configured, true);

        if ($decoded !== false && strlen($decoded) === SODIUM_CRYPTO_SIGN_PUBLICKEYBYTES) {
            return $decoded;
        }

        if (preg_match('/^[0-9a-fA-F]{64}$/', $configured)) {
            return hex2bin($configured);
        }

        if (strlen($configured) === SODIUM_CRYPTO_SIGN_PUBLICKEYBYTES) {
            return $configured;
        }

        return null;
    }

    /**
     * Verify signature + payload shape + site code binding. Returns the payload.
     *
     * @throws ApiException
     */
    public function verifyDocument(array $document): array
    {
        $payload = $document['payload'] ?? null;
        $signature = $document['signature'] ?? null;

        if (! is_array($payload) || ! is_string($signature) || trim($signature) === '') {
            throw ApiException::licenseInvalid();
        }

        $required = [
            'license_id', 'site_id', 'site_code', 'max_rooms', 'status',
            'issued_at', 'expires_at', 'offline_grace_days', 'version',
        ];

        foreach ($required as $key) {
            if (! array_key_exists($key, $payload)) {
                throw ApiException::licenseInvalid('Payload lisensi tidak lengkap.');
            }
        }

        $allowedStatuses = [
            self::STATUS_TRIAL, self::STATUS_ACTIVE, self::STATUS_GRACE,
            self::STATUS_EXPIRED, self::STATUS_SUSPENDED, self::STATUS_CANCELLED,
        ];

        if (! in_array($payload['status'], $allowedStatuses, true)) {
            throw ApiException::licenseInvalid('Status lisensi tidak dikenal.');
        }

        if (! is_numeric($payload['max_rooms']) || ! is_numeric($payload['offline_grace_days'])) {
            throw ApiException::licenseInvalid();
        }

        $expiresAt = $this->parseDate($payload['expires_at']);

        if (! $expiresAt) {
            throw ApiException::licenseInvalid('Tanggal kedaluwarsa lisensi tidak valid.');
        }

        $publicKey = $this->decodePublicKey();

        if ($publicKey === null) {
            throw ApiException::licenseInvalid('Kunci publik lisensi belum dikonfigurasi.');
        }

        $signatureBinary = base64_decode($signature, true);

        if ($signatureBinary === false || strlen($signatureBinary) !== SODIUM_CRYPTO_SIGN_BYTES) {
            throw ApiException::licenseInvalid('Signature lisensi tidak valid.');
        }

        $verified = sodium_crypto_sign_verify_detached(
            $signatureBinary,
            $this->canonicalJson($payload),
            $publicKey
        );

        if (! $verified) {
            throw ApiException::licenseInvalid('Signature lisensi tidak valid.');
        }

        $expectedSiteCode = trim((string) config('services.cloud.site_code', ''));

        if ($expectedSiteCode !== '' && (string) $payload['site_code'] !== $expectedSiteCode) {
            throw ApiException::licenseInvalid('site_code lisensi tidak cocok dengan server ini.');
        }

        return $payload;
    }

    /**
     * Verify and store a signed license document. Resets the offline counter.
     */
    public function storeDocument(array $document, ?string $siteName = null): SiteLicenseCache
    {
        $payload = $this->verifyDocument($document);

        $cache = $this->cache() ?? new SiteLicenseCache;
        $branding = SiteBranding::query()->first();

        $cache->fill([
            'license_id' => (string) $payload['license_id'],
            'site_code' => (string) $payload['site_code'],
            'site_name' => $siteName ?: ($cache->site_name ?: ($branding?->site_name ?: 'Karaoke')),
            'payload_json' => $payload,
            'signature' => (string) $document['signature'],
            'status' => (string) $payload['status'],
            'max_rooms' => (int) $payload['max_rooms'],
            'offline_grace_days' => (int) $payload['offline_grace_days'],
            'offline_days_count' => 0,
            'issued_at' => $this->parseDate($payload['issued_at'] ?? null),
            'expires_at' => $this->parseDate($payload['expires_at']),
            'last_verified_online_at' => now(),
        ]);

        $cache->save();

        SiteLicenseCache::query()->where('id', '!=', $cache->id)->delete();

        return $cache;
    }

    /**
     * Evaluate the cached license + offline grace policy.
     *
     * @return array{status:string,payload:?array,offline_days:int,max_rooms:int,grace_days:int,warning_days:int,can_start:bool,last_verified_at:?Carbon,expires_at:?Carbon,issued_at:?Carbon,license_id:?string,site_code:?string}
     */
    public function evaluate(): array
    {
        $cache = $this->cache();

        $empty = [
            'status' => self::STATUS_INVALID,
            'payload' => null,
            'offline_days' => 0,
            'max_rooms' => 0,
            'grace_days' => 7,
            'warning_days' => self::WARNING_AFTER_DAYS,
            'can_start' => false,
            'last_verified_at' => null,
            'expires_at' => null,
            'issued_at' => null,
            'license_id' => null,
            'site_code' => null,
        ];

        if (! $cache || ! is_array($cache->payload_json) || ! is_string($cache->signature)) {
            return $empty;
        }

        try {
            $payload = $this->verifyDocument([
                'payload' => $cache->payload_json,
                'signature' => $cache->signature,
            ]);
        } catch (Throwable) {
            return $empty;
        }

        $now = now();
        $graceDays = max(1, (int) ($payload['offline_grace_days'] ?? 7));
        $lastVerified = $cache->last_verified_online_at;
        $offlineDays = $lastVerified
            ? max(0, (int) floor(($now->getTimestamp() - $lastVerified->getTimestamp()) / 86400))
            : 0;

        $expiresAt = $this->parseDate($payload['expires_at']);
        $issuedAt = $this->parseDate($payload['issued_at'] ?? null);
        $payloadStatus = (string) $payload['status'];
        $warningDays = min(self::WARNING_AFTER_DAYS, $graceDays);

        if ($payloadStatus === self::STATUS_CANCELLED) {
            $status = self::STATUS_CANCELLED;
        } elseif ($payloadStatus === self::STATUS_SUSPENDED) {
            $status = self::STATUS_SUSPENDED;
        } elseif ($payloadStatus === self::STATUS_EXPIRED || ($expiresAt && $now->greaterThan($expiresAt))) {
            $status = self::STATUS_EXPIRED;
        } elseif ($offlineDays >= $graceDays) {
            $status = self::STATUS_SUSPENDED;
        } elseif ($offlineDays >= $warningDays) {
            $status = self::STATUS_GRACE;
        } else {
            $status = $payloadStatus === self::STATUS_TRIAL ? self::STATUS_TRIAL : self::STATUS_ACTIVE;
        }

        return [
            'status' => $status,
            'payload' => $payload,
            'offline_days' => $offlineDays,
            'max_rooms' => (int) $payload['max_rooms'],
            'grace_days' => $graceDays,
            'warning_days' => $warningDays,
            'can_start' => in_array($status, [self::STATUS_TRIAL, self::STATUS_ACTIVE, self::STATUS_GRACE], true),
            'last_verified_at' => $lastVerified,
            'expires_at' => $expiresAt,
            'issued_at' => $issuedAt,
            'license_id' => (string) $payload['license_id'],
            'site_code' => (string) $payload['site_code'],
        ];
    }

    /**
     * Public LicenseInfo payload (contract §2.3).
     */
    public function info(): array
    {
        $evaluation = $this->evaluate();
        $cache = $this->cache();

        $status = $evaluation['status'] === self::STATUS_INVALID
            ? self::STATUS_EXPIRED
            : $evaluation['status'];

        $siteCode = $evaluation['site_code']
            ?? ($cache?->site_code ?: (string) config('services.cloud.site_code', ''));

        return [
            'site_code' => $siteCode,
            'site_name' => Presented::siteName(),
            'status' => $status,
            'max_rooms' => $evaluation['max_rooms'],
            'issued_at' => Presented::iso($evaluation['issued_at'] ?? $cache?->issued_at),
            'expires_at' => Presented::iso($evaluation['expires_at'] ?? $cache?->expires_at),
            'offline_grace_days' => $evaluation['grace_days'],
            'offline_days_count' => $evaluation['offline_days'],
            'last_verified_online_at' => Presented::iso($evaluation['last_verified_at']),
            'can_start_session' => $evaluation['can_start'],
            'can_extend_session' => $evaluation['can_start'],
        ];
    }

    public function status(): string
    {
        return $this->evaluate()['status'];
    }

    public function canStartSession(): bool
    {
        return $this->evaluate()['can_start'];
    }

    public function maxRooms(): int
    {
        return $this->evaluate()['max_rooms'];
    }

    /**
     * @throws ApiException
     */
    public function assertCanStart(): void
    {
        $evaluation = $this->evaluate();

        if ($evaluation['status'] === self::STATUS_INVALID) {
            throw ApiException::licenseInvalid();
        }

        if (in_array($evaluation['status'], [self::STATUS_SUSPENDED, self::STATUS_CANCELLED], true)) {
            throw ApiException::licenseSuspended();
        }

        if ($evaluation['status'] === self::STATUS_EXPIRED) {
            throw ApiException::licenseExpired();
        }
    }

    /**
     * @throws ApiException
     */
    public function assertCanExtend(): void
    {
        $this->assertCanStart();
    }

    /**
     * Force an online revalidation against the Cloud. Keeps the cached license
     * untouched when the Cloud cannot be reached.
     *
     * @throws ApiException
     */
    public function refreshOnline(): array
    {
        try {
            $document = $this->cloud->fetchLicense();
            $this->storeDocument($document);
        } catch (ApiException $e) {
            if ($e->errorCode === 'license_invalid') {
                throw $e;
            }

            throw new ApiException('license_refresh_failed', 'Gagal menyegarkan lisensi dari cloud.', 503);
        } catch (Throwable) {
            throw new ApiException('license_refresh_failed', 'Gagal menyegarkan lisensi dari cloud.', 503);
        }

        return $this->info();
    }

    /**
     * @throws ApiException
     */
    public function applyCloudDocument(array $document, ?string $siteName = null): SiteLicenseCache
    {
        try {
            return $this->storeDocument($document, $siteName);
        } catch (ApiException $e) {
            throw $e;
        } catch (Throwable $e) {
            throw ApiException::licenseInvalid($e->getMessage());
        }
    }

    private function parseDate(mixed $value): ?Carbon
    {
        if ($value === null || $value === '') {
            return null;
        }

        try {
            return Carbon::parse($value, config('app.timezone'));
        } catch (Throwable) {
            return null;
        }
    }

    private function sortKeys(mixed $value): mixed
    {
        if (! is_array($value)) {
            return $value;
        }

        if (array_is_list($value)) {
            return array_map(fn ($item) => $this->sortKeys($item), $value);
        }

        ksort($value);

        foreach ($value as $k => $v) {
            $value[$k] = $this->sortKeys($v);
        }

        return $value;
    }
}
