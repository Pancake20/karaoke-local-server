<?php

namespace App\Services;

use App\Models\MediaCacheEntry;
use App\Models\QueueItem;
use App\Services\YouTube\MediaCache;
use App\Support\YouTubeUrl;
use Illuminate\Support\Collection;

class RoomCatalogService
{
    public const DEFAULT_PER_PAGE = 24;

    public const MAX_PER_PAGE = 50;

    public const SORTS = ['recent', 'plays'];

    public function __construct(protected MediaCache $cache) {}

    /**
     * @return array{items: array<int, array<string, mixed>>, meta: array{page:int, per_page:int, total:int, has_more:bool}}
     */
    public function paginate(string $search, int $page, int $perPage, string $sort): array
    {
        $page = max(1, $page);
        $perPage = max(1, min(self::MAX_PER_PAGE, $perPage));
        $sort = in_array($sort, self::SORTS, true) ? $sort : 'recent';
        $search = trim($search);

        $query = MediaCacheEntry::query();

        if ($search !== '') {
            $like = '%'.$search.'%';
            $query->whereIn('video_id', QueueItem::query()
                ->select('youtube_video_id')
                ->whereNotNull('youtube_video_id')
                ->where(function ($where) use ($like) {
                    $where->where('title', 'like', $like)
                        ->orWhere('channel_title', 'like', $like);
                }));
        }

        $total = (clone $query)->count();

        if ($sort === 'plays') {
            $query->orderByDesc('play_count')
                ->orderByDesc('last_played_at')
                ->orderByDesc('created_at')
                ->orderByDesc('id');
        } else {
            $query->orderByRaw('CASE WHEN last_played_at IS NULL THEN 1 ELSE 0 END')
                ->orderByDesc('last_played_at')
                ->orderByDesc('created_at')
                ->orderByDesc('id');
        }

        $entries = $query->forPage($page, $perPage)->get()
            ->filter(fn (MediaCacheEntry $entry) => $this->cache->verify($entry))
            ->values();

        return [
            'items' => $this->present($entries),
            'meta' => [
                'page' => $page,
                'per_page' => $perPage,
                'total' => $total,
                'has_more' => $page * $perPage < $total,
            ],
        ];
    }

    /**
     * @param  Collection<int, MediaCacheEntry>  $entries
     * @return array<int, array<string, mixed>>
     */
    private function present(Collection $entries): array
    {
        if ($entries->isEmpty()) {
            return [];
        }

        $latestItems = QueueItem::query()
            ->with(['session.room'])
            ->whereIn('youtube_video_id', $entries->pluck('video_id')->all())
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->get()
            ->unique('youtube_video_id')
            ->keyBy('youtube_video_id');

        return $entries->map(function (MediaCacheEntry $entry) use ($latestItems): array {
            $item = $latestItems->get($entry->video_id);
            $title = trim((string) ($item?->title ?? ''));

            return [
                'video_id' => $entry->video_id,
                'title' => $title !== '' ? $title : $entry->video_id,
                'channel_title' => (string) ($item?->channel_title ?? ''),
                'thumbnail_url' => ($item?->thumbnail_url ?: null) ?? YouTubeUrl::thumbnailUrl($entry->video_id),
                'duration_seconds' => $entry->duration_seconds !== null ? (int) $entry->duration_seconds : null,
                'room_name' => $item?->session?->room?->name,
                'last_played_at' => Presented::iso($entry->last_played_at),
                'play_count' => (int) $entry->play_count,
                'codec' => (string) $entry->codec,
            ];
        })->all();
    }
}
