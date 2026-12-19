<?php

namespace App\Http\Controllers\Api\Local;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Device;
use App\Services\PlaybackService;
use App\Services\YouTubeService;
use Illuminate\Http\Request;

class YouTubeController extends Controller
{
    public function __construct(
        protected YouTubeService $youtube,
        protected PlaybackService $playback,
    ) {}

    public function search(Request $request)
    {
        $device = $request->attributes->get('device');
        $room = $device instanceof Device ? $device->room : null;

        if (! $room || ! $this->playback->activeSession($room)) {
            throw ApiException::conflict('Tidak ada sesi aktif di ruangan ini.');
        }

        $data = $request->validate([
            'q' => ['required', 'string', 'max:100'],
            'maxResults' => ['nullable', 'integer', 'min:1', 'max:10'],
        ]);

        $query = trim($data['q']);

        if ($query === '') {
            return response()->json([]);
        }

        $deviceKey = $device instanceof Device
            ? hash('sha256', 'youtube-search-device|'.$device->id)
            : null;

        $results = $this->youtube->search($query, (int) ($data['maxResults'] ?? 5), $deviceKey);

        return response()->json($results);
    }

    public function source(string $videoId)
    {
        return response()->json($this->youtube->source($videoId));
    }

    public function stream(Request $request, string $videoId)
    {
        if (! $request->hasValidRelativeSignature()) {
            throw new ApiException('forbidden', 'Tanda tangan stream tidak valid atau sudah kedaluwarsa.', 403);
        }

        $artifact = $this->youtube->streamArtifact($videoId);

        if ($artifact === null) {
            throw ApiException::notFound('Sumber video tidak ditemukan.');
        }

        return response()->file($artifact['path'], [
            'Content-Type' => 'video/mp4',
            'Content-Disposition' => 'inline',
            'Cache-Control' => 'private, max-age=0, no-store',
        ]);
    }
}
