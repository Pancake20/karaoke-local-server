<?php

namespace Tests\Unit;

use App\Support\YouTubeUrl;
use PHPUnit\Framework\TestCase;

class YouTubeUrlTest extends TestCase
{
    public function test_extracts_video_id_from_supported_formats(): void
    {
        $id = 'dQw4w9WgXcQ';

        $inputs = [
            $id,
            "https://www.youtube.com/watch?v={$id}",
            "https://www.youtube.com/watch?v={$id}&t=42s",
            "https://youtu.be/{$id}",
            "https://youtu.be/{$id}?t=10",
            "https://www.youtube.com/shorts/{$id}",
            "https://www.youtube.com/embed/{$id}?start=5",
            "https://www.youtube.com/v/{$id}",
            "https://www.youtube.com/live/{$id}?feature=share",
            "https://m.youtube.com/watch?v={$id}",
            "https://music.youtube.com/watch?v={$id}",
            "https://www.youtube-nocookie.com/embed/{$id}",
            "https://youtube.com/watch?v={$id}",
        ];

        foreach ($inputs as $input) {
            $this->assertSame($id, YouTubeUrl::extractVideoId($input), $input);
        }
    }

    public function test_rejects_invalid_inputs_and_hosts(): void
    {
        $inputs = [
            '',
            '   ',
            'short',
            'https://vimeo.com/12345678901',
            'https://notyoutube.com/watch?v=dQw4w9WgXcQ',
            'https://www.youtube.com/watch?v=short',
            'https://www.youtube.com/watch?v=dQw4w9WgXc!',
            'https://www.youtube.com/channel/UC1234567890',
            'https://youtu.be/',
            'https://www.youtube.com/',
        ];

        foreach ($inputs as $input) {
            $this->assertNull(YouTubeUrl::extractVideoId($input), $input);
        }
    }

    public function test_canonical_and_thumbnail_urls(): void
    {
        $id = 'dQw4w9WgXcQ';

        $this->assertSame('https://www.youtube.com/watch?v='.$id, YouTubeUrl::canonicalUrl($id));
        $this->assertSame('https://img.youtube.com/vi/'.$id.'/hqdefault.jpg', YouTubeUrl::thumbnailUrl($id));
        $this->assertSame($id, YouTubeUrl::validId($id));
        $this->assertNull(YouTubeUrl::validId('too-short'));
    }
}
