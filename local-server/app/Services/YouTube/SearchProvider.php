<?php

namespace App\Services\YouTube;

use App\Exceptions\ApiException;

interface SearchProvider
{
    public function available(): bool;

    /**
     * @return array<int, array<string, mixed>>
     *
     * @throws ApiException
     */
    public function search(string $query, int $maxResults, ?string $deviceKey = null): array;
}
