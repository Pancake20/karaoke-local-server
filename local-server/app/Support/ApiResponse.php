<?php

namespace App\Support;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

final class ApiResponse
{
    public const REQUEST_ID_ATTRIBUTE = 'request_id';

    /**
     * Related id for the current request (client supplied or generated).
     */
    public static function requestId(?Request $request = null): string
    {
        $request ??= request();

        $id = $request?->attributes->get(self::REQUEST_ID_ATTRIBUTE);

        if (! is_string($id) || $id === '') {
            $id = (string) Str::uuid();
            $request?->attributes->set(self::REQUEST_ID_ATTRIBUTE, $id);
        }

        return $id;
    }

    public static function error(
        string $code,
        string $message,
        int $status,
        array $errors = [],
        ?Request $request = null,
        ?int $retryAfter = null,
    ): JsonResponse {
        $request ??= request();
        $requestId = self::requestId($request);
        $serverTime = now()->toIso8601String();
        $errorsObject = (object) $errors;
        $payload = [
            'success' => false,
            'code' => $code,
            'message' => $message,
            'errors' => $errorsObject,
            'error' => [
                'code' => $code,
                'message' => $message,
                'details' => $errorsObject,
            ],
            'meta' => [
                'request_id' => $requestId,
                'server_time' => $serverTime,
            ],
        ];
        $headers = [
            'X-Request-Id' => $requestId,
            'X-Server-Time' => $serverTime,
        ];

        if ($retryAfter !== null) {
            $retryAfter = max(1, $retryAfter);
            $payload['retry_after'] = $retryAfter;
            $payload['error']['retry_after'] = $retryAfter;
            $payload['meta']['retry_after'] = $retryAfter;
            $headers['Retry-After'] = (string) $retryAfter;
        }

        return response()->json($payload, $status, $headers);
    }
}
