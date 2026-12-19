<?php

use App\Exceptions\ApiException;
use App\Http\Middleware\AttachRequestMetadata;
use App\Http\Middleware\AuthenticateBroadcast;
use App\Http\Middleware\AuthenticateDevice;
use App\Http\Middleware\EnsureRole;
use App\Http\Middleware\EnsureUserActive;
use App\Http\Middleware\ExpireOverdueRoomSession;
use App\Support\ApiResponse;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Exceptions\ThrottleRequestsException;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\MethodNotAllowedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withBroadcasting(
        __DIR__.'/../routes/channels.php',
        ['middleware' => ['auth.broadcast']],
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->append(AttachRequestMetadata::class);
        $middleware->redirectGuestsTo(fn () => null);

        $middleware->alias([
            'active' => EnsureUserActive::class,
            'role' => EnsureRole::class,
            'auth.device' => AuthenticateDevice::class,
            'auth.broadcast' => AuthenticateBroadcast::class,
            'expire.room-session' => ExpireOverdueRoomSession::class,
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $wantsApi = fn (Request $request): bool => $request->is('api/*') || $request->is('broadcasting/*') || $request->expectsJson();

        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*') || $request->is('broadcasting/*') || $request->expectsJson(),
        );

        $exceptions->render(function (HttpResponseException $e, Request $request) {
            return $e->getResponse();
        });

        $exceptions->render(function (ApiException $e, Request $request) {
            return ApiResponse::error($e->errorCode, $e->getMessage(), $e->status, $e->errors, $request, $e->retryAfter);
        });

        $exceptions->render(function (ValidationException $e, Request $request) use ($wantsApi) {
            if (! $wantsApi($request)) {
                return null;
            }

            return ApiResponse::error(
                'validation_error',
                $e->getMessage() ?: 'Data yang diberikan tidak valid.',
                422,
                $e->errors(),
                $request,
            );
        });

        $exceptions->render(function (AuthenticationException $e, Request $request) use ($wantsApi) {
            if (! $wantsApi($request)) {
                return null;
            }

            return ApiResponse::error('unauthenticated', 'Autentikasi diperlukan.', 401, [], $request);
        });

        $exceptions->render(function (AuthorizationException $e, Request $request) use ($wantsApi) {
            if (! $wantsApi($request)) {
                return null;
            }

            return ApiResponse::error('forbidden', 'Anda tidak memiliki akses untuk aksi ini.', 403, [], $request);
        });

        $exceptions->render(function (AccessDeniedHttpException $e, Request $request) use ($wantsApi) {
            if (! $wantsApi($request)) {
                return null;
            }

            return ApiResponse::error('forbidden', 'Anda tidak memiliki akses untuk aksi ini.', 403, [], $request);
        });

        $exceptions->render(function (ModelNotFoundException $e, Request $request) use ($wantsApi) {
            if (! $wantsApi($request)) {
                return null;
            }

            return ApiResponse::error('not_found', 'Data tidak ditemukan.', 404, [], $request);
        });

        $exceptions->render(function (NotFoundHttpException $e, Request $request) use ($wantsApi) {
            if (! $wantsApi($request)) {
                return null;
            }

            return ApiResponse::error('not_found', 'Data tidak ditemukan.', 404, [], $request);
        });

        $exceptions->render(function (MethodNotAllowedHttpException $e, Request $request) use ($wantsApi) {
            if (! $wantsApi($request)) {
                return null;
            }

            return ApiResponse::error('method_not_allowed', 'Metode HTTP tidak diizinkan.', 405, [], $request);
        });

        $exceptions->render(function (ThrottleRequestsException $e, Request $request) use ($wantsApi) {
            if (! $wantsApi($request)) {
                return null;
            }

            $retryAfter = null;

            foreach ($e->getHeaders() as $name => $value) {
                if (strtolower((string) $name) === 'retry-after' && is_numeric($value)) {
                    $retryAfter = max(1, (int) ceil((float) $value));
                    break;
                }
            }

            return ApiResponse::error('too_many_requests', 'Terlalu banyak permintaan. Coba lagi nanti.', 429, [], $request, $retryAfter);
        });

        $exceptions->render(function (Throwable $e, Request $request) use ($wantsApi) {
            if (! $wantsApi($request)) {
                return null;
            }

            $message = config('app.debug') ? $e->getMessage() : 'Terjadi kesalahan pada server.';

            return ApiResponse::error('server_error', $message ?: 'Terjadi kesalahan pada server.', 500, [], $request);
        });
    })->create();
