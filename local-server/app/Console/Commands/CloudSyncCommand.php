<?php

namespace App\Console\Commands;

use App\Services\CloudSyncService;
use Illuminate\Console\Command;

class CloudSyncCommand extends Command
{
    protected $signature = 'cloud:sync';

    protected $description = 'Queue and deliver cloud heartbeat/telemetry (with pending audit logs) to the Cloud';

    public function handle(CloudSyncService $sync): int
    {
        $result = $sync->syncNow();

        if (! $result['configured']) {
            $this->warn('Cloud sync belum dikonfigurasi (CLOUD_API_URL / SITE_CODE / SITE_API_TOKEN).');

            return self::SUCCESS;
        }

        $this->info(sprintf(
            'Cloud sync selesai: %d terkirim, %d gagal, %d menunggu.',
            $result['sent'],
            $result['failed'],
            $result['pending'],
        ));

        return self::SUCCESS;
    }
}
