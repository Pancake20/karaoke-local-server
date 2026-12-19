<?php

namespace App\Services;

use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;
use RuntimeException;

class CloudClient
{
    public function isConfigured(): bool
    {
        return $this->baseUrl() !== ''
            && $this->token() !== ''
            && $this->siteCode() !== '';
    }

    public function baseUrl(): string
    {
        return rtrim((string) config('services.cloud.url', ''), '/');
    }

    public function siteCode(): string
    {
        return (string) config('services.cloud.site_code', '');
    }

    public function token(): string
    {
        return (string) config('services.cloud.token', '');
    }

    /**
     * Download the current signed license document from the Cloud gateway.
     */
    public function fetchLicense(): array
    {
        $this->ensureConfigured();

        $response = $this->client()->get($this->siteUrl('/license'));

        if (! $response->successful()) {
            throw new RuntimeException('Cloud license request failed with HTTP '.$response->status());
        }

        $body = $response->json();

        $license = is_array($body) ? ($body['license'] ?? $body) : null;

        if (! is_array($license) || ! isset($license['payload'], $license['signature'])) {
            throw new RuntimeException('Cloud license response did not contain a signed license document.');
        }

        return $license;
    }

    public function heartbeat(array $telemetry): array
    {
        $this->ensureConfigured();

        $response = $this->client()->post($this->siteUrl('/heartbeat'), $telemetry);

        if (! $response->successful()) {
            throw new RuntimeException('Cloud heartbeat failed with HTTP '.$response->status());
        }

        return (array) $response->json();
    }

    public function syncTelemetry(array $telemetry, array $auditLogs): array
    {
        $this->ensureConfigured();

        $response = $this->client()->post($this->baseUrl().'/api/cloud/telemetry/sync', [
            'site_code' => $this->siteCode(),
            'telemetry' => $telemetry,
            'audit_logs' => $auditLogs,
        ]);

        if (! $response->successful()) {
            throw new RuntimeException('Cloud telemetry sync failed with HTTP '.$response->status());
        }

        return (array) $response->json();
    }

    protected function client(): PendingRequest
    {
        return Http::withHeaders([
            'X-Site-Token' => $this->token(),
            'Accept' => 'application/json',
        ])->timeout((int) config('services.cloud.timeout', 10));
    }

    protected function siteUrl(string $suffix): string
    {
        return $this->baseUrl().'/api/cloud/sites/'.rawurlencode($this->siteCode()).$suffix;
    }

    protected function ensureConfigured(): void
    {
        if (! $this->isConfigured()) {
            throw new RuntimeException('Cloud sync is not configured (CLOUD_API_URL / SITE_CODE / SITE_API_TOKEN).');
        }
    }
}
