<?php

namespace Tests\Feature;

use App\Models\Device;
use App\Models\LocalAuditLog;
use App\Models\SiteBranding;
use Illuminate\Http\UploadedFile;
use Tests\TestCase;

class BrandingLogoTest extends TestCase
{
    private const PNG_ONE = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';

    private const PNG_TWO = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

    private const GIF_ONE = 'R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';

    private const PNG_WIDE = 'iVBORw0KGgoAAAANSUhEUgAAD6EAAAABCAYAAAAltTqeAAAAAElFTkSuQmCC';

    /** @var list<string> */
    private array $tempFiles = [];

    protected function tearDown(): void
    {
        foreach ($this->tempFiles as $path) {
            if (is_file($path)) {
                unlink($path);
            }
        }

        parent::tearDown();
    }

    private function uploadedFile(string $name, string $content, string $mime): UploadedFile
    {
        $path = tempnam(sys_get_temp_dir(), 'kk-logo-');

        if ($path === false) {
            $this->fail('Tidak dapat membuat berkas sementara untuk test logo.');
        }

        file_put_contents($path, $content);
        $this->tempFiles[] = $path;

        return new UploadedFile($path, $name, $mime, null, true);
    }

    private function png(string $base64): string
    {
        return base64_decode($base64, true);
    }

    public function test_owner_uploads_logo_and_public_route_serves_image(): void
    {
        $this->installLicense();
        $this->setBranding(['site_name' => 'Karaoke Harmoni', 'primary_color' => '#112233']);
        $owner = $this->makeOwner();
        $bytes = $this->png(self::PNG_ONE);

        $response = $this->withHeaders($this->apiHeaders($owner))->post('/api/local/branding/logo', [
            'logo' => $this->uploadedFile('logo.png', $bytes, 'image/png'),
        ]);

        $response->assertOk();
        $response->assertJsonMissingPath('data');
        $response->assertJsonPath('site_name', 'Karaoke Harmoni');
        $response->assertJsonPath('primary_color', '#112233');
        $response->assertJsonPath('logo_type', 'image');

        $stored = SiteBranding::query()->firstOrFail();
        $expectedVersion = substr(hash('sha256', $stored->logo_data.$stored->updated_at), 0, 12);
        $expectedUrl = 'https://local.test/api/local/branding/logo?v='.$expectedVersion;
        $response->assertJsonPath('logo_url', $expectedUrl);
        $this->assertSame(base64_encode($bytes), $stored->logo_data);
        $this->assertSame('image/png', $stored->logo_mime);
        $this->assertSame('', $stored->logo_url);

        $public = $this->get('/api/local/branding/logo?v='.$expectedVersion);
        $public->assertOk();
        $public->assertHeader('Content-Type', 'image/png');
        $public->assertHeader('Content-Length', (string) strlen($bytes));
        $public->assertHeader('X-Content-Type-Options', 'nosniff');
        $this->assertStringContainsString('public', (string) $public->headers->get('Cache-Control'));
        $this->assertStringContainsString('max-age=86400', (string) $public->headers->get('Cache-Control'));
        $this->assertSame($bytes, $public->getContent());

        $branding = $this->getJson('/api/local/branding');
        $branding->assertOk();
        $branding->assertJsonPath('logo_url', $expectedUrl);

        $room = $this->makeRoom(['name' => 'Ruang Logo']);
        $token = $this->makeDeviceToken($room, Device::TYPE_ROOM_CLIENT);
        $state = $this->withHeaders($this->deviceHeaders($token))->getJson('/api/local/room/state');
        $state->assertOk();
        $state->assertJsonPath('branding.logo_url', $expectedUrl);

        $audit = LocalAuditLog::query()->where('action', 'branding.logo_uploaded')->first();
        $this->assertNotNull($audit);
        $this->assertSame($owner->id, $audit->user_id);
        $this->assertSame(['logo_mime' => 'image/png', 'logo_bytes' => strlen($bytes)], $audit->details_json);
        $this->assertStringNotContainsString(base64_encode($bytes), json_encode($audit->details_json));
    }

    public function test_uploading_again_replaces_logo_and_changes_versioned_url(): void
    {
        $this->installLicense();
        $this->setBranding(['site_name' => 'Karaoke Harmoni']);
        $owner = $this->makeOwner();
        $headers = $this->apiHeaders($owner);
        $firstBytes = $this->png(self::PNG_ONE);
        $secondBytes = $this->png(self::PNG_TWO);
        $this->assertNotSame($firstBytes, $secondBytes);

        $first = $this->withHeaders($headers)->post('/api/local/branding/logo', [
            'logo' => $this->uploadedFile('pertama.png', $firstBytes, 'image/png'),
        ])->assertOk();
        $firstUrl = $first->json('logo_url');

        $second = $this->withHeaders($headers)->post('/api/local/branding/logo', [
            'logo' => $this->uploadedFile('kedua.png', $secondBytes, 'image/png'),
        ])->assertOk();
        $secondUrl = $second->json('logo_url');

        $this->assertNotSame($firstUrl, $secondUrl);
        $this->assertStringStartsWith('https://local.test/api/local/branding/logo?v=', $secondUrl);

        $stored = SiteBranding::query()->firstOrFail();
        $this->assertSame(base64_encode($secondBytes), $stored->logo_data);
        $this->assertSame('image/png', $stored->logo_mime);
        $this->assertSame($secondBytes, $this->get('/api/local/branding/logo')->assertOk()->getContent());
    }

    public function test_delete_logo_clears_storage_and_public_route_returns_404(): void
    {
        $this->installLicense();
        $this->setBranding(['site_name' => 'Karaoke Harmoni']);
        $owner = $this->makeOwner();
        $headers = $this->apiHeaders($owner);
        $bytes = $this->png(self::PNG_ONE);

        $this->getJson('/api/local/branding/logo')->assertNotFound()->assertJsonPath('code', 'not_found');

        $this->withHeaders($headers)->post('/api/local/branding/logo', [
            'logo' => $this->uploadedFile('logo.png', $bytes, 'image/png'),
        ])->assertOk();

        $deleted = $this->withHeaders($headers)->deleteJson('/api/local/branding/logo');
        $deleted->assertOk();
        $deleted->assertJsonMissingPath('data');
        $deleted->assertJsonPath('logo_url', '');
        $deleted->assertJsonPath('site_name', 'Karaoke Harmoni');

        $stored = SiteBranding::query()->firstOrFail();
        $this->assertNull($stored->logo_data);
        $this->assertNull($stored->logo_mime);
        $this->assertSame('', $stored->logo_url);

        $this->getJson('/api/local/branding/logo')->assertNotFound()->assertJsonPath('code', 'not_found');
        $audit = LocalAuditLog::query()->where('action', 'branding.logo_deleted')->first();
        $this->assertNotNull($audit);
        $this->assertSame($owner->id, $audit->user_id);

        $this->withHeaders($headers)->deleteJson('/api/local/branding/logo')->assertOk()->assertJsonPath('logo_url', '');
    }

    public function test_logo_upload_and_delete_require_owner_role(): void
    {
        $this->installLicense();
        $this->setBranding(['site_name' => 'Karaoke Harmoni']);
        $owner = $this->makeOwner();
        $cashier = $this->makeCashier();
        $bytes = $this->png(self::PNG_ONE);

        $this->withHeaders($this->apiHeaders($owner))->post('/api/local/branding/logo', [
            'logo' => $this->uploadedFile('logo.png', $bytes, 'image/png'),
        ])->assertOk();

        $forbiddenUpload = $this->withHeaders($this->apiHeaders($cashier))->post('/api/local/branding/logo', [
            'logo' => $this->uploadedFile('logo.png', $bytes, 'image/png'),
        ]);
        $this->assertErrorEnvelope($forbiddenUpload, 403, 'forbidden');

        $forbiddenDelete = $this->withHeaders($this->apiHeaders($cashier))->deleteJson('/api/local/branding/logo');
        $this->assertErrorEnvelope($forbiddenDelete, 403, 'forbidden');

        $this->assertSame(base64_encode($bytes), SiteBranding::query()->firstOrFail()->logo_data);
    }

    public function test_logo_upload_validation_rejects_invalid_files(): void
    {
        $this->installLicense();
        $this->setBranding(['site_name' => 'Karaoke Harmoni']);
        $owner = $this->makeOwner();
        $headers = $this->apiHeaders($owner);

        $cases = [
            'missing' => [],
            'text disguised as png' => ['logo' => $this->uploadedFile('logo.png', 'bukan gambar', 'image/png')],
            'svg' => ['logo' => $this->uploadedFile('logo.svg', '<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'image/svg+xml')],
            'gif' => ['logo' => $this->uploadedFile('logo.gif', base64_decode(self::GIF_ONE, true), 'image/gif')],
            'width over 4000 pixels' => ['logo' => $this->uploadedFile('lebar.png', $this->png(self::PNG_WIDE), 'image/png')],
            'over one megabyte' => ['logo' => $this->uploadedFile('besar.png', str_repeat('a', (1024 * 1024) + 1), 'image/png')],
        ];

        foreach ($cases as $label => $payload) {
            $response = $this->withHeaders($headers)->post('/api/local/branding/logo', $payload);
            $this->assertErrorEnvelope($response, 422, 'validation_error');
            $response->assertJsonStructure(['errors' => ['logo']]);
            $this->assertNull(SiteBranding::query()->firstOrFail()->logo_data, $label);
        }
    }

    public function test_branding_update_after_upload_keeps_logo(): void
    {
        $this->installLicense();
        $this->setBranding(['site_name' => 'Karaoke Harmoni']);
        $owner = $this->makeOwner();
        $headers = $this->apiHeaders($owner);
        $bytes = $this->png(self::PNG_ONE);

        $this->withHeaders($headers)->post('/api/local/branding/logo', [
            'logo' => $this->uploadedFile('logo.png', $bytes, 'image/png'),
        ])->assertOk();

        $updated = $this->withHeaders($headers)->putJson('/api/local/branding', [
            'site_name' => 'Karaoke Baru',
            'tagline' => 'Nyanyi Seru',
            'primary_color' => '#ff00aa',
            'secondary_color' => '#112233',
            'receipt_footer' => 'Sampai jumpa',
        ]);
        $updated->assertOk();
        $updated->assertJsonPath('site_name', 'Karaoke Baru');
        $updated->assertJsonPath('tagline', 'Nyanyi Seru');
        $this->assertStringStartsWith('https://local.test/api/local/branding/logo?v=', $updated->json('logo_url'));

        $stored = SiteBranding::query()->firstOrFail();
        $this->assertSame(base64_encode($bytes), $stored->logo_data);
        $this->assertSame('image/png', $stored->logo_mime);
        $this->assertSame($bytes, $this->get('/api/local/branding/logo')->assertOk()->getContent());

        $legacy = $this->withHeaders($headers)->putJson('/api/local/branding', [
            'logo_url' => 'https://cdn.example/logo-lama.png',
        ]);
        $legacy->assertOk();
        $this->assertStringStartsWith('https://local.test/api/local/branding/logo?v=', $legacy->json('logo_url'));
        $this->assertNotSame('https://cdn.example/logo-lama.png', $legacy->json('logo_url'));
        $this->assertSame(base64_encode($bytes), SiteBranding::query()->firstOrFail()->logo_data);

        $public = $this->getJson('/api/local/branding');
        $public->assertOk();
        $this->assertStringStartsWith('https://local.test/api/local/branding/logo?v=', $public->json('logo_url'));
        $this->assertStringNotContainsString('cdn.example', (string) $public->json('logo_url'));
    }
}
