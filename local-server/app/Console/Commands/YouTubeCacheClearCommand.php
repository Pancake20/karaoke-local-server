<?php

namespace App\Console\Commands;

use App\Services\YouTube\MediaCache;
use Illuminate\Console\Command;

class YouTubeCacheClearCommand extends Command
{
    protected $signature = 'youtube:cache:clear {--force : Hapus tanpa konfirmasi}';

    protected $description = 'Delete every local YouTube cache file and index row';

    public function handle(MediaCache $cache): int
    {
        if (! $this->option('force') && ! $this->confirm('Hapus seluruh cache media YouTube lokal?', false)) {
            $this->info('Dibatalkan.');

            return self::SUCCESS;
        }

        $rows = $cache->clear();

        $this->info(sprintf('Cache media lokal dihapus: %d entri.', $rows));

        return self::SUCCESS;
    }
}
