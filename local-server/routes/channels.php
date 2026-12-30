<?php

use App\Models\Device;
use App\Models\User;
use Illuminate\Support\Facades\Broadcast;

/*
|--------------------------------------------------------------------------
| Broadcast Channels
|--------------------------------------------------------------------------
| Authenticated via /broadcasting/auth with middleware auth.broadcast,
| which sets the resolver to either a portal User or a room Device.
*/

Broadcast::channel('room.{roomId}', function (User|Device $actor, string $roomId) {
    if ($actor instanceof User) {
        return $actor->is_active;
    }

    return $actor->room_id === $roomId;
});

Broadcast::channel('site.monitoring', function (User|Device $actor) {
    return $actor instanceof User && $actor->is_active;
});

Broadcast::channel('site.waitress', function (User|Device $actor) {
    return $actor instanceof User && $actor->is_active;
});

Broadcast::channel('site.notifications', function (User|Device $actor) {
    return $actor instanceof User && $actor->is_active;
});
