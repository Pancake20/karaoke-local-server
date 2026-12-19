<?php

namespace App\Providers;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        RateLimiter::for('login', function (Request $request) {
            $email = strtolower((string) $request->input('email'));

            return Limit::perMinute(5)->by($email.'|'.$request->ip())->response(
                fn (Request $request, array $headers) => \App\Support\ApiResponse::error(
                    'too_many_requests',
                    'Terlalu banyak percobaan login. Coba lagi nanti.',
                    429,
                    [],
                    $request,
                )->withHeaders($headers)
            );
        });

        RateLimiter::for('pairing', function (Request $request) {
            return Limit::perMinute(10)->by($request->ip())->response(
                fn (Request $request, array $headers) => \App\Support\ApiResponse::error(
                    'too_many_requests',
                    'Terlalu banyak percobaan pairing. Coba lagi nanti.',
                    429,
                    [],
                    $request,
                )->withHeaders($headers)
            );
        });

        RateLimiter::for('device', function (Request $request) {
            $device = $request->attributes->get('device');
            $key = $device?->id ?? $request->ip();

            return Limit::perMinute(120)->by($key)->response(
                fn (Request $request, array $headers) => \App\Support\ApiResponse::error(
                    'too_many_requests',
                    'Terlalu banyak permintaan perangkat. Coba lagi nanti.',
                    429,
                    [],
                    $request,
                )->withHeaders($headers)
            );
        });

        RateLimiter::for('youtube-search', function (Request $request) {
            $device = $request->attributes->get('device');
            $key = 'yt-search:'.($device?->id ?? $request->ip());

            return Limit::perMinute(30)->by($key)->response(
                fn (Request $request, array $headers) => \App\Support\ApiResponse::error(
                    'too_many_requests',
                    'Terlalu banyak permintaan pencarian. Coba lagi nanti.',
                    429,
                    [],
                    $request,
                )->withHeaders($headers)
            );
        });

        RateLimiter::for('portal', function (Request $request) {
            $user = $request->user();
            $key = $user?->id ?? $request->ip();

            return Limit::perMinute(300)->by($key);
        });
    }
}
