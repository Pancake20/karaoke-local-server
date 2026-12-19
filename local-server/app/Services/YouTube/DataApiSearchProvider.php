<?php

namespace App\Services\YouTube;

use App\Exceptions\ApiException;
use Illuminate\Support\Facades\Http;
use Throwable;

class DataApiSearchProvider implements SearchProvider
{
    private const ENDPOINT = 'https://www.googleapis.com/youtube/v3/search';

    public function available(): bool
    {
        return trim((string) config('youtube.data_api_key')) !== '';
    }

    public function search(string $query, int $maxResults, ?string $deviceKey = null): array
    {
        try {
            $response = Http::acceptJson()
                ->timeout(max(1, (int) config('youtube.timeout', 14)))
                ->get(self::ENDPOINT, [
                    'part' => 'snippet',
                    'type' => 'video',
                    'q' => $query,
                    'maxResults' => $maxResults,
                    'key' => (string) config('youtube.data_api_key'),
                ]);
        } catch (Throwable) {
            throw new ApiException('youtube_search_failed', 'Pencarian YouTube gagal.', 502);
        }

        if (! $response->successful()) {
            throw new ApiException('youtube_search_failed', 'Pencarian YouTube gagal.', 502);
        }

        $items = $response->json('items');

        if (! is_array($items)) {
            throw new ApiException('youtube_search_failed', 'Pencarian YouTube gagal.', 502);
        }

        $results = [];

        foreach ($items as $item) {
            if (! is_array($item)) {
                continue;
            }

            $rawId = $item['id'] ?? null;
            $videoId = is_array($rawId) && is_string($rawId['videoId'] ?? null) ? $rawId['videoId'] : '';

            $snippet = is_array($item['snippet'] ?? null) ? $item['snippet'] : [];
            $thumbnails = is_array($snippet['thumbnails'] ?? null) ? $snippet['thumbnails'] : [];
            $thumbnail = null;

            foreach (['high', 'medium', 'default'] as $size) {
                $candidate = $thumbnails[$size] ?? null;

                if (is_array($candidate) && is_string($candidate['url'] ?? null)) {
                    $thumbnail = $candidate['url'];
                    break;
                }
            }

            $results[] = [
                'video_id' => $videoId,
                'title' => (string) ($snippet['title'] ?? ''),
                'channel_title' => (string) ($snippet['channelTitle'] ?? ''),
                'thumbnail_url' => $thumbnail,
            ];
        }

        return $results;
    }
}
