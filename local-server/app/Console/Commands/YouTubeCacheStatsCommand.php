<?php

namespace App\Console\Commands;

use App\Services\YouTube\MediaCache;
use Illuminate\Console\Command;

class YouTubeCacheStatsCommand extends Command
{
    protected $signature = 'youtube:cache:stats';

    protected $description = 'Show local YouTube media cache usage, quota, and disk headroom';

    public function handle(MediaCache $cache): int
    {
        $stats = $cache->stats();

        $this->table(['Metrik', 'Nilai'], [
            ['Aktif', $stats['enabled'] ? 'ya' : 'tidak'],
            ['Entri', (string) $stats['entries']],
            ['Total MB', (string) $stats['total_mb']],
            ['Kuota MB', (string) $stats['max_mb']],
            ['Batas low-water %', (string) $stats['low_water_percent']],
            ['Sisa disk minimum MB', (string) $stats['min_free_mb']],
            ['Umur minimum (detik)', (string) $stats['min_age_seconds']],
            ['Sisa disk MB', $stats['disk_free_mb'] === null ? 'tidak diketahui' : (string) $stats['disk_free_mb']],
            ['Dilindungi (sedang diputar)', (string) $stats['protected_playing']],
        ]);

        return self::SUCCESS;
    }
}
