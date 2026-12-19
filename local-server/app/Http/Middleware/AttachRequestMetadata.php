<?php

namespace App\Http\Middleware;

use App\Support\ApiResponse;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class AttachRequestMetadata
{
    public function handle(Request $request, Closure $next): Response
    {
        $provided = $request->header('X-Request-Id');
        $requestId = is_string($provided) && trim($provided) !== ''
            ? trim($provided)
            : (string) \Illuminate\Support\Str::uuid();

        $request->attributes->set(ApiResponse::REQUEST_ID_ATTRIBUTE, $requestId);

        $response = $next($request);

        $response->headers->set('X-Request-Id', $requestId);
        $response->headers->set('X-Server-Time', now()->toIso8601String());

        return $response;
    }
}
