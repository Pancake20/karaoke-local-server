<?php

namespace App\Services;

use App\Models\CloudSyncOutbox;
use App\Models\Device;
use App\Models\KaraokeSession;
use App\Models\LocalAuditLog;
use App\Models\Room;
use App\Models\Transaction;
use Throwable;

class CloudSyncService
{
    public function __construct(
        protected CloudClient $cloud,
        protected LicenseService $license,
    ) {}

    public function telemetry(): array
    {
        $startOfDay = now()->startOfDay();
        $endOfDay = now()->endOfDay();

        return [
            'active_rooms_count' => Room::query()->where('status', Room::STATUS_OCCUPIED)->count(),
            'devices_online' => Device::query()
                ->where('last_seen_at', '>=', now()->subMinutes(Device::ONLINE_WINDOW_MINUTES))
                ->count(),
            'daily_sessions_count' => KaraokeSession::query()
                ->whereBetween('started_at', [$startOfDay, $endOfDay])
                ->count(),
            'daily_revenue_summary' => (int) Transaction::query()
                ->whereBetween('paid_at', [$startOfDay, $endOfDay])
                ->sum('amount'),
            'server_online' => true,
            'recorded_at' => now()->toIso8601String(),
        ];
    }

    public function unsyncedAuditLogs(int $limit = 50): array
    {
        return LocalAuditLog::query()
            ->whereNull('synced_to_cloud_at')
            ->orderBy('created_at')
            ->limit($limit)
            ->get()
            ->map(fn (LocalAuditLog $log) => [
                'id' => $log->id,
                'action' => $log->action,
                'details' => $log->details_json ?? [],
                'occurred_at' => Presented::iso($log->created_at),
            ])
            ->all();
    }

    public function queueHeartbeat(): CloudSyncOutbox
    {
        return CloudSyncOutbox::create([
            'type' => 'heartbeat',
            'payload_json' => ['telemetry' => $this->telemetry()],
            'attempts' => 0,
            'available_at' => now(),
        ]);
    }

    public function queueTelemetry(): CloudSyncOutbox
    {
        return CloudSyncOutbox::create([
            'type' => 'telemetry',
            'payload_json' => [
                'telemetry' => $this->telemetry(),
                'audit_logs' => $this->unsyncedAuditLogs(),
            ],
            'attempts' => 0,
            'available_at' => now(),
        ]);
    }

    /**
     * Deliver pending outbox items with exponential backoff on failure.
     *
     * @return array{sent:int,failed:int}
     */
    public function flush(int $limit = 20): array
    {
        $items = CloudSyncOutbox::query()
            ->whereNull('sent_at')
            ->where('available_at', '<=', now())
            ->orderBy('created_at')
            ->limit($limit)
            ->get();

        $sent = 0;
        $failed = 0;

        foreach ($items as $item) {
            try {
                $this->deliver($item);

                $item->update([
                    'sent_at' => now(),
                    'attempts' => $item->attempts + 1,
                    'last_error' => null,
                ]);

                $sent++;
            } catch (Throwable $e) {
                $attempts = $item->attempts + 1;
                $delay = min(3600, 30 * (2 ** min($attempts, 7)));

                $item->update([
                    'attempts' => $attempts,
                    'available_at' => now()->addSeconds($delay),
                    'last_error' => mb_substr($e->getMessage(), 0, 500),
                ]);

                $failed++;
            }
        }

        return ['sent' => $sent, 'failed' => $failed];
    }

    /**
     * Queue heartbeat + telemetry (and pending audit logs) then flush the outbox.
     *
     * @return array{configured:bool,sent:int,failed:int,pending:int}
     */
    public function syncNow(): array
    {
        if (! $this->cloud->isConfigured()) {
            return [
                'configured' => false,
                'sent' => 0,
                'failed' => 0,
                'pending' => CloudSyncOutbox::query()->whereNull('sent_at')->count(),
            ];
        }

        $this->queueHeartbeat();
        $this->queueTelemetry();

        $result = $this->flush();

        return [
            'configured' => true,
            'sent' => $result['sent'],
            'failed' => $result['failed'],
            'pending' => CloudSyncOutbox::query()->whereNull('sent_at')->count(),
        ];
    }

    protected function deliver(CloudSyncOutbox $item): void
    {
        $payload = is_array($item->payload_json) ? $item->payload_json : [];

        if ($item->type === 'heartbeat') {
            $response = $this->cloud->heartbeat($payload['telemetry'] ?? []);
            $this->applyLicense($response);

            return;
        }

        if ($item->type === 'telemetry') {
            $auditLogs = $payload['audit_logs'] ?? [];
            $response = $this->cloud->syncTelemetry($payload['telemetry'] ?? [], $auditLogs);
            $this->applyLicense($response);

            $ids = array_values(array_filter(array_column($auditLogs, 'id')));

            if ($ids !== []) {
                LocalAuditLog::query()
                    ->whereIn('id', $ids)
                    ->whereNull('synced_to_cloud_at')
                    ->update(['synced_to_cloud_at' => now()]);
            }
        }
    }

    protected function applyLicense(array $response): void
    {
        if (! isset($response['license']) || ! is_array($response['license'])) {
            return;
        }

        $siteName = is_array($response['site'] ?? null) ? ($response['site']['name'] ?? null) : null;

        $this->license->storeDocument($response['license'], $siteName);
    }
}
