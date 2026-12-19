<?php

namespace App\Http\Controllers\Api\Local;

use App\Http\Controllers\Controller;
use App\Models\Room;
use App\Models\SiteBranding;
use App\Services\AuditLogger;
use App\Services\Presented;
use App\Services\Realtime;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class BrandingController extends Controller
{
    public function __construct(protected AuditLogger $audit) {}

    public function show()
    {
        return response()->json(Presented::branding());
    }

    public function update(Request $request)
    {
        $data = $request->validate([
            'site_name' => ['sometimes', 'required', 'string', 'max:100'],
            'tagline' => ['sometimes', 'nullable', 'string', 'max:150'],
            'logo_url' => ['sometimes', 'nullable', 'string', 'max:2048'],
            'logo_type' => ['sometimes', Rule::in(['image', 'video'])],
            'primary_color' => ['sometimes', 'nullable', 'string', 'max:20', 'regex:/^#?[0-9a-fA-F]{3,8}$/'],
            'secondary_color' => ['sometimes', 'nullable', 'string', 'max:20', 'regex:/^#?[0-9a-fA-F]{3,8}$/'],
            'receipt_footer' => ['sometimes', 'nullable', 'string', 'max:255'],
            'theme' => ['sometimes', 'nullable', 'array'],
        ]);

        $branding = SiteBranding::query()->first() ?? new SiteBranding([
            'site_name' => 'Karaoke',
            'logo_type' => 'image',
        ]);

        $branding->fill($data)->save();

        $this->audit->log('branding.updated', [
            'site_name' => $branding->site_name,
            'tagline' => $branding->tagline,
            'logo_url' => $branding->logo_url,
            'logo_type' => $branding->logo_type,
            'primary_color' => $branding->primary_color,
            'secondary_color' => $branding->secondary_color,
            'receipt_footer' => $branding->receipt_footer,
        ], $request->user());

        $this->broadcastBranding();

        return response()->json(Presented::branding());
    }

    public function logo()
    {
        $branding = SiteBranding::query()->first();
        $encoded = $branding?->logo_data;

        if (! is_string($encoded) || $encoded === '') {
            abort(404);
        }

        $bytes = base64_decode($encoded, true);

        if ($bytes === false) {
            abort(404);
        }

        $mime = in_array($branding->logo_mime, ['image/jpeg', 'image/png', 'image/webp'], true)
            ? $branding->logo_mime
            : 'image/png';

        return response($bytes, 200, [
            'Content-Type' => $mime,
            'Content-Length' => (string) strlen($bytes),
            'Cache-Control' => 'public, max-age=86400',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    public function uploadLogo(Request $request)
    {
        $request->validate([
            'logo' => ['required', 'file', 'mimes:jpg,jpeg,png,webp', 'max:1024', 'dimensions:max_width=4000,max_height=4000'],
        ]);

        $file = $request->file('logo');
        $raw = (string) file_get_contents($file->getRealPath());
        $mime = match ($file->getMimeType()) {
            'image/jpeg', 'image/jpg' => 'image/jpeg',
            'image/webp' => 'image/webp',
            default => 'image/png',
        };

        $branding = SiteBranding::query()->first() ?? new SiteBranding([
            'site_name' => 'Karaoke',
            'logo_type' => 'image',
        ]);

        $branding->fill([
            'logo_data' => base64_encode($raw),
            'logo_mime' => $mime,
            'logo_url' => '',
            'logo_type' => 'image',
        ])->save();

        $this->audit->log('branding.logo_uploaded', [
            'logo_mime' => $mime,
            'logo_bytes' => strlen($raw),
        ], $request->user());

        $this->broadcastBranding();

        return response()->json(Presented::branding());
    }

    public function deleteLogo(Request $request)
    {
        $branding = SiteBranding::query()->first();

        if ($branding) {
            $branding->fill([
                'logo_data' => null,
                'logo_mime' => null,
                'logo_url' => '',
            ])->save();
        }

        $this->audit->log('branding.logo_deleted', [], $request->user());
        $this->broadcastBranding();

        return response()->json(Presented::branding());
    }

    private function broadcastBranding(): void
    {
        Room::query()->pluck('id')->each(function (string $roomId) {
            $room = Room::query()->find($roomId);

            if ($room) {
                Realtime::roomState($room, 'branding.updated');
            }
        });
    }
}
