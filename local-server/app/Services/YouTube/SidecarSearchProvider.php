<?php

namespace App\Services\YouTube;

use App\Exceptions\ApiException;
use Illuminate\Support\Facades\Http;
use Throwable;

class SidecarSearchProvider implements SearchProvider
{
    public function available(): bool
    {
        return trim((string) config('youtube.search_url')) !== '';
    }

    public function search(string $query, int $maxResults): array
    {
        try {
            $response = Http::acceptJson()
                ->timeout((int) config('youtube.timeout', 10))
                ->get(rtrim((string) config('youtube.search_url'), '/').'/search', [
                    'q' => $query,
                    'maxResults' => $maxResults,
                ]);
        } catch (Throwable) {
            throw new ApiException('youtube_search_failed', 'Pencarian YouTube gagal.', 502);
        }

        if (! $response->successful()) {
            throw new ApiException('youtube_search_failed', 'Pencarian YouTube gagal.', 502);
        }

        $body = $response->json();
        $items = is_array($body) ? ($body['results'] ?? $body['items'] ?? $body) : [];

        if (! is_array($items)) {
            throw new ApiException('youtube_search_failed', 'Pencarian YouTube gagal.', 502);
        }

        return array_values(array_filter($items, 'is_array'));
    }
}
