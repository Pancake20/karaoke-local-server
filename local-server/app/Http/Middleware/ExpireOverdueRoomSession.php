<?php

namespace App\Http\Middleware;

use App\Models\Device;
use App\Services\SessionService;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class ExpireOverdueRoomSession
{
    public function __construct(protected SessionService $sessions) {}

    public function handle(Request $request, Closure $next): Response
    {
        $device = $request->attributes->get('device');

        if ($device instanceof Device) {
            $room = $device->room;

            if ($room) {
                $this->sessions->expireOverdueForRoom($room->id);
                $room->refresh();
            }
        }

        return $next($request);
    }
}
