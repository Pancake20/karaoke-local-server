<?php

namespace App\Support;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class ListResponder
{
    /**
     * Flat JSON array by default; opt into pagination with ?page= or ?per_page=.
     */
    public static function respond(Request $request, Builder $query, callable $map, int $defaultPerPage = 15): JsonResponse
    {
        if ($request->query->has('page') || $request->query->has('per_page')) {
            $perPage = (int) $request->query('per_page', $defaultPerPage);
            $perPage = max(1, min(200, $perPage));

            $paginator = $query->paginate($perPage);

            return response()->json([
                'data' => collect($paginator->items())->map($map)->values()->all(),
                'meta' => [
                    'current_page' => $paginator->currentPage(),
                    'per_page' => $paginator->perPage(),
                    'total' => $paginator->total(),
                    'last_page' => $paginator->lastPage(),
                ],
            ]);
        }

        return response()->json($query->get()->map($map)->values()->all());
    }
}
