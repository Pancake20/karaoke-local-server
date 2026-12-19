<?php

namespace App\Console\Commands;

use App\Services\YouTube\MediaCache;
use Illuminate\Console\Command;

class YouTubeCacheReconcileCommand extends Command
{
    protected $signature = 'youtube:cache:reconcile';

    protected $description = 'Reconcile cache index rows with files on disk and remove orphan parts';

    public function handle(MediaCache $cache): int
    {
        $result = $cache->reconcile();

        if ($result['skipped'] !== null) {
            $this->warn(sprintf('Rekonsiliasi cache dilewati (%s).', $result['skipped']));

            return self::SUCCESS;
        }

        $this->info(sprintf(
            'Rekonsiliasi cache selesai: %d row dihapus, %d file hilang dibersihkan, %d file orphan dihapus, %d file sementara/.part dihapus.',
            $result['rows_removed'],
            $result['files_removed'],
            $result['orphans_removed'],
            $result['parts_removed'],
        ));

        return self::SUCCESS;
    }
}
