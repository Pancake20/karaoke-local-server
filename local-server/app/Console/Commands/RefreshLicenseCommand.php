<?php

namespace App\Console\Commands;

use App\Exceptions\ApiException;
use App\Services\LicenseService;
use Illuminate\Console\Command;

class RefreshLicenseCommand extends Command
{
    protected $signature = 'license:refresh';

    protected $description = 'Refresh the signed license from the Cloud and verify it offline';

    public function handle(LicenseService $license): int
    {
        try {
            $info = $license->refreshOnline();
        } catch (ApiException $e) {
            $this->error('Gagal menyegarkan lisensi: '.$e->getMessage());

            return self::FAILURE;
        }

        $this->info(sprintf(
            'Lisensi diperbarui: status=%s, berlaku hingga=%s, offline_days=%d.',
            $info['status'],
            (string) $info['expires_at'],
            $info['offline_days_count'],
        ));

        return self::SUCCESS;
    }
}
