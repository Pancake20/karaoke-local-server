<?php

namespace App\Http\Middleware;

use App\Models\Device;
use App\Models\User;
use App\Support\ApiResponse;
use Closure;
use Illuminate\Http\Request;
use Laravel\Sanctum\PersonalAccessToken;
use Symfony\Component\HttpFoundation\Response;

class AuthenticateBroadcast
{
    public function handle(Request $request, Closure $next): Response
    {
        $token = $request->bearerToken();

        if (! is_string($token) || $token === '') {
            return ApiResponse::error('unauthenticated', 'Autentikasi diperlukan.', 401, [], $request);
        }

        $accessToken = PersonalAccessToken::findToken($token);

        if ($accessToken && $accessToken->tokenable instanceof User) {
            $user = $accessToken->tokenable;

            if (! $user->is_active) {
                return ApiResponse::error('account_disabled', 'Akun dinonaktifkan.', 403, [], $request);
            }

            $request->setUserResolver(fn () => $user);

            return $next($request);
        }

        $device = Device::query()
            ->where('device_token_hash', hash('sha256', $token))
            ->first();

        if ($device) {
            $request->setUserResolver(fn () => $device);

            return $next($request);
        }

        return ApiResponse::error('unauthenticated', 'Token tidak valid.', 401, [], $request);
    }
}
