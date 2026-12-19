<?php

namespace App\Console\Commands;

use App\Services\YouTube\MediaCache;
use Illuminate\Console\Command;

class YouTubeCachePruneCommand extends Command
{
    protected $signature = 'youtube:cache:prune';

    protected $description = 'Evict least-recently-played cache entries and stale temp files';

    public function handle(MediaCache $cache): int
    {
        $result = $cache->prune();

        if ($result['skipped'] !== null) {
            $this->warn(sprintf('Prune cache dilewati (%s).', $result['skipped']));

            return self::SUCCESS;
        }

        $this->info(sprintf(
            'Prune cache selesai: %d entri dihapus, %d byte dibebaskan, total %d byte, %d dilindungi, %d file sementara dihapus.',
            $result['evicted'],
            $result['freed_bytes'],
            $result['total_bytes'],
            $result['protected'],
            $result['parts_removed'],
        ));

        return self::SUCCESS;
    }
}
