<?php

use Illuminate\Support\Facades\Schedule;

Schedule::command('sessions:warning')->everyMinute()->withoutOverlapping();
Schedule::command('sessions:expire')->everyMinute()->withoutOverlapping();
Schedule::command('cloud:sync')->everyFiveMinutes()->withoutOverlapping();
Schedule::command('license:refresh')->hourly()->withoutOverlapping();
Schedule::command('youtube:cache:prune')->everyTenMinutes()->withoutOverlapping();
