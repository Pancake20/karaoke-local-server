<?php

namespace App\Services\YouTube;

use App\Exceptions\ApiException;
use Illuminate\Http\Client\Response as ClientResponse;
use Illuminate\Support\Facades\Http;
use Throwable;

class SidecarSearchProvider implements SearchProvider
{
    public function available(): bool
    {
        return trim((string) config('youtube.search_url')) !== '';
    }

    public function search(string $query, int $maxResults, ?string $deviceKey = null): array
    {
        try {
            $request = Http::acceptJson()
                ->timeout(max(1, (int) config('youtube.timeout', 14)));

            if ($deviceKey !== null && $deviceKey !== '') {
                $request = $request->withHeaders(['X-Device-Key' => $deviceKey]);
            }

            $response = $request->get(rtrim((string) config('youtube.search_url'), '/').'/search', [
                'q' => $query,
                'maxResults' => $maxResults,
            ]);
        } catch (Throwable) {
            throw new ApiException('youtube_search_failed', 'Pencarian YouTube gagal.', 502);
        }

        if ($response->status() === 429) {
            throw ApiException::tooManyRequests(
                $this->retryAfterSeconds($response),
                'Terlalu banyak permintaan pencarian. Coba lagi nanti.',
            );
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

    private function retryAfterSeconds(ClientResponse $response): int
    {
        $candidates = [
            $response->header('Retry-After'),
        ];
        $body = $response->json();

        if (is_array($body)) {
            $candidates[] = $body['retry_after'] ?? null;
            $candidates[] = $body['error']['retry_after'] ?? null;
            $candidates[] = $body['meta']['retry_after'] ?? null;
        }

        foreach ($candidates as $candidate) {
            if (is_numeric($candidate)) {
                $seconds = (int) ceil((float) $candidate);

                if ($seconds >= 1) {
                    return $seconds;
                }
            }
        }

        return 1;
    }
}
