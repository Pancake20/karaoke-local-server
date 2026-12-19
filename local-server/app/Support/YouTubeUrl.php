<?php

namespace App\Support;

final class YouTubeUrl
{
    public const VIDEO_ID_PATTERN = '/^[A-Za-z0-9_-]{11}$/';

    /**
     * Accept a bare 11-char video id or a YouTube URL and return the video id.
     */
    public static function extractVideoId(string $input): ?string
    {
        $input = trim($input);

        if ($input === '') {
            return null;
        }

        if (preg_match(self::VIDEO_ID_PATTERN, $input)) {
            return $input;
        }

        $parts = parse_url($input);

        if (! is_array($parts) || empty($parts['host'])) {
            return null;
        }

        $host = strtolower($parts['host']);
        $host = preg_replace('/^www\./', '', $host);

        if ($host === 'youtu.be') {
            $path = trim($parts['path'] ?? '', '/');
            $id = explode('/', $path)[0] ?? '';

            return self::validId($id);
        }

        if ($host !== 'youtube.com' && ! str_ends_with($host, '.youtube.com') && $host !== 'youtube-nocookie.com' && ! str_ends_with($host, '.youtube-nocookie.com')) {
            return null;
        }

        $path = trim($parts['path'] ?? '', '/');
        parse_str($parts['query'] ?? '', $query);

        if ($path === 'watch' || $path === '') {
            $id = $query['v'] ?? null;

            return is_string($id) ? self::validId($id) : null;
        }

        if (preg_match('~^(shorts|embed|v|live)/([^/?]+)~', $path, $matches)) {
            return self::validId($matches[2]);
        }

        return null;
    }

    public static function validId(?string $id): ?string
    {
        return is_string($id) && preg_match(self::VIDEO_ID_PATTERN, $id) ? $id : null;
    }

    public static function canonicalUrl(string $videoId): string
    {
        return 'https://www.youtube.com/watch?v='.$videoId;
    }

    public static function thumbnailUrl(string $videoId): string
    {
        return 'https://img.youtube.com/vi/'.$videoId.'/hqdefault.jpg';
    }
}
