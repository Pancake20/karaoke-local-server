import { describe, expect, it } from 'vitest';
import { isAllowedPlayerPageUrl } from '../shared/youtube';

const PLAYER_URL = 'file:///opt/karaoke/dist/renderer/player.html';

describe('isAllowedPlayerPageUrl', () => {
  it('mengizinkan about:blank dan player.html lokal yang sama', () => {
    expect(isAllowedPlayerPageUrl('about:blank', PLAYER_URL)).toBe(true);
    expect(isAllowedPlayerPageUrl(PLAYER_URL, PLAYER_URL)).toBe(true);
    expect(isAllowedPlayerPageUrl(`${PLAYER_URL}#x`, PLAYER_URL)).toBe(true);
  });

  it('menolak halaman YouTube, origin lain, dan file lokal lain', () => {
    expect(isAllowedPlayerPageUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ', PLAYER_URL)).toBe(
      false,
    );
    expect(isAllowedPlayerPageUrl('https://www.youtube.com/', PLAYER_URL)).toBe(false);
    expect(isAllowedPlayerPageUrl('https://consent.youtube.com/m?continue=x', PLAYER_URL)).toBe(
      false,
    );
    expect(isAllowedPlayerPageUrl('https://evil.test/player.html', PLAYER_URL)).toBe(false);
    expect(isAllowedPlayerPageUrl('http://www.youtube.com/watch?v=dQw4w9WgXcQ', PLAYER_URL)).toBe(
      false,
    );
    expect(isAllowedPlayerPageUrl('file:///etc/passwd', PLAYER_URL)).toBe(false);
    expect(isAllowedPlayerPageUrl('file:///opt/karaoke/dist/renderer/player.html.evil', PLAYER_URL)).toBe(
      false,
    );
    expect(isAllowedPlayerPageUrl('file:///opt/karaoke/dist/renderer/player.html?x=1', PLAYER_URL)).toBe(
      false,
    );
    expect(isAllowedPlayerPageUrl('javascript:alert(1)', PLAYER_URL)).toBe(false);
    expect(
      isAllowedPlayerPageUrl('data:text/html,<script>location="https://www.youtube.com"</script>', PLAYER_URL),
    ).toBe(false);
    expect(isAllowedPlayerPageUrl('bukan url', PLAYER_URL)).toBe(false);
  });

  it('hanya mengizinkan player.html milik aplikasi ini', () => {
    const other = 'file:///tmp/player.html';
    expect(isAllowedPlayerPageUrl(other, PLAYER_URL)).toBe(false);
    expect(isAllowedPlayerPageUrl(PLAYER_URL, other)).toBe(false);
    expect(isAllowedPlayerPageUrl(PLAYER_URL, 'bukan url')).toBe(false);
  });
});
