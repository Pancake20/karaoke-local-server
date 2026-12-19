<?php

namespace App\Http\Middleware;

use App\Exceptions\ApiException;
use App\Models\Device;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class AuthenticateDevice
{
    public function handle(Request $request, Closure $next): Response
    {
        $token = $request->bearerToken();

        if (! is_string($token) || $token === '') {
            throw ApiException::unauthenticated('Token perangkat diperlukan.');
        }

        $device = Device::query()
            ->with('room')
            ->where('device_token_hash', hash('sha256', $token))
            ->first();

        if (! $device || ! $device->room) {
            throw ApiException::unauthenticated('Token perangkat tidak valid.');
        }

        if (! $device->last_seen_at || $device->last_seen_at->lt(now()->subSeconds(30))) {
            $device->forceFill(['last_seen_at' => now()])->saveQuietly();
        }

        $request->attributes->set('device', $device);
        $request->setUserResolver(fn () => $device);

        return $next($request);
    }
}
