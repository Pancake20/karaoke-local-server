<?php

namespace App\Console\Commands;

use App\Services\SessionService;
use Illuminate\Console\Command;

class SendSessionWarningsCommand extends Command
{
    protected $signature = 'sessions:warning';

    protected $description = 'Broadcast a session.warning event 5 minutes before active sessions end';

    public function handle(SessionService $sessions): int
    {
        $count = $sessions->sendWarnings();

        $this->info(sprintf('Peringatan sesi dikirim: %d.', $count));

        return self::SUCCESS;
    }
}
