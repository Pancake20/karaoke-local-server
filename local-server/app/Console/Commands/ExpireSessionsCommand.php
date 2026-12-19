<?php

namespace App\Console\Commands;

use App\Services\SessionService;
use Illuminate\Console\Command;

class ExpireSessionsCommand extends Command
{
    protected $signature = 'sessions:expire';

    protected $description = 'Auto-end active sessions whose scheduled end time has passed';

    public function handle(SessionService $sessions): int
    {
        $count = $sessions->expireOverdue();

        $this->info(sprintf('Sesi kedaluwarsa diakhiri: %d.', $count));

        return self::SUCCESS;
    }
}
