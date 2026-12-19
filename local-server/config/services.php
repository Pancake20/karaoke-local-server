<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Resend, Postmark, AWS, and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

    'cloud' => [
        'url' => rtrim((string) env('CLOUD_API_URL', 'http://localhost:8081'), '/'),
        'site_code' => (string) env('SITE_CODE', ''),
        'token' => (string) (env('SITE_API_TOKEN') ?: env('CLOUD_SITE_TOKEN', '')),
        'timeout' => (int) env('CLOUD_HTTP_TIMEOUT', 10),
    ],

    'license' => [
        'public_key' => (string) env('LICENSE_PUBLIC_KEY', ''),
    ],

    'pairing' => [
        'ttl_minutes' => (int) env('PAIRING_CODE_TTL_MINUTES', 10),
    ],

];
