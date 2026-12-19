import { describe, expect, it } from 'vitest';
import { compileRule, compileRules, createMatcher, ruleMatches } from '../main/adblock/matcher';
import { ALLOW_RULES, BLOCK_RULES } from '../main/adblock/rules';

describe('adblock matcher', () => {
  it('memblokir domain iklan beserta subdomain dengan batas domain aman', () => {
    const matcher = createMatcher(['||ads.example.com^']);
    expect(matcher.shouldBlock('https://ads.example.com/banner.js')).toBe(true);
    expect(matcher.shouldBlock('http://sub.ads.example.com/x')).toBe(true);
    expect(matcher.shouldBlock('https://example.com/ads.js')).toBe(false);
    expect(matcher.shouldBlock('https://notads.example.com/banner.js')).toBe(false);
    expect(matcher.shouldBlock('https://ads.example.com.evil.test/x')).toBe(false);
  });

  it('mencocokkan aturan path, prefix, wildcard, dan substring', () => {
    const matcher = createMatcher([
      '||youtube.com/pagead/',
      '|https://tracker.test/pixel',
      '*/ads/*.js',
      'sponsored-banner',
    ]);
    expect(matcher.shouldBlock('https://www.youtube.com/pagead/adview?ai=1')).toBe(true);
    expect(matcher.shouldBlock('https://www.youtube.com/watch?v=abc')).toBe(false);
    expect(matcher.shouldBlock('https://tracker.test/pixel.gif')).toBe(true);
    expect(matcher.shouldBlock('https://tracker.test/other')).toBe(false);
    expect(matcher.shouldBlock('https://cdn.test/ads/foo.js')).toBe(true);
    expect(matcher.shouldBlock('https://cdn.test/content/sponsored-banner.html')).toBe(true);
    expect(matcher.shouldBlock('https://cdn.test/content/hero.jpg')).toBe(false);
  });

  it('allowlist selalu menang atas aturan blokir', () => {
    const matcher = createMatcher(
      ['||example.com^', '||example.com/ads/'],
      ['@@||example.com/embed/'],
    );
    expect(matcher.shouldBlock('https://example.com/ads/banner.js')).toBe(true);
    expect(matcher.shouldBlock('https://example.com/embed/xyz')).toBe(false);
    expect(matcher.shouldBlock('https://example.com/lain/xyz')).toBe(true);
  });

  it('mengabaikan komentar, baris kosong, dan URL non-http', () => {
    const rules = compileRules(['', '  ', '# komentar', '! komentar', '||doubleclick.net^']);
    expect(rules).toHaveLength(1);
    expect(rules[0].host).toBe('doubleclick.net');
    expect(compileRule('||bad*host^')).toBeNull();
    const matcher = createMatcher(BLOCK_RULES, ALLOW_RULES);
    expect(matcher.shouldBlock('not a url')).toBe(false);
    expect(matcher.shouldBlock('file:///tmp/doubleclick.net')).toBe(false);
  });

  it('matcher melaporkan jumlah aturan', () => {
    const matcher = createMatcher(['||a.test^', '||b.test^'], ['@@||c.test^']);
    expect(matcher.blockRuleCount).toBe(2);
    expect(matcher.allowRuleCount).toBe(1);
  });

  it('compileRule mengurai tipe aturan', () => {
    const domain = compileRule('||ads.test^');
    expect(domain).toMatchObject({ kind: 'domain', host: 'ads.test', allow: false });
    const withPath = compileRule('||youtube.com/pagead/');
    expect(withPath).toMatchObject({ kind: 'domain', host: 'youtube.com', path: '/pagead/' });
    const prefix = compileRule('|https://tracker.test/pixel');
    expect(prefix).toMatchObject({ kind: 'prefix', prefix: 'https://tracker.test/pixel' });
    const pattern = compileRule('ad*banner');
    expect(pattern?.kind).toBe('pattern');
    const allowed = compileRule('@@||ok.test^');
    expect(allowed).toMatchObject({ allow: true, kind: 'domain' });
    const url = new URL('https://ok.test/x');
    expect(ruleMatches(allowed!, url)).toBe(true);
  });
});

describe('daftar aturan Room Client', () => {
  const matcher = createMatcher(BLOCK_RULES, ALLOW_RULES);

  it('memblokir iklan dan tracker umum', () => {
    expect(matcher.shouldBlock('https://pubads.g.doubleclick.net/gampad/ads')).toBe(true);
    expect(matcher.shouldBlock('https://www.googlesyndication.com/pagead/js/adsbygoogle.js')).toBe(
      true,
    );
    expect(matcher.shouldBlock('https://www.youtube.com/pagead/adview?ai=1')).toBe(true);
    expect(matcher.shouldBlock('https://www.youtube.com/get_midroll_info?ei=x')).toBe(true);
    expect(matcher.shouldBlock('https://www.youtube.com/api/stats/ads?x=1')).toBe(true);
    expect(matcher.shouldBlock('https://www.youtube.com/youtubei/v1/log_event?alt=json')).toBe(true);
    expect(matcher.shouldBlock('https://www.google-analytics.com/collect')).toBe(true);
    expect(matcher.shouldBlock('https://connect.facebook.net/en_US/sdk.js')).toBe(true);
  });

  it('tidak pernah memblokir API player, embed, halaman watch, dan streaming YouTube', () => {
    expect(matcher.shouldBlock('https://www.youtube.com/iframe_api')).toBe(false);
    expect(matcher.shouldBlock('https://www.youtube.com/embed/dQw4w9WgXcQ')).toBe(false);
    expect(matcher.shouldBlock('https://www.youtube.com/s/player/abc/player_ias.vflset/en_US/base.js')).toBe(
      false,
    );
    expect(
      matcher.shouldBlock(
        'https://www.youtube.com/s/desktop/abc/jsbin/desktop_polymer.vflset/desktop_polymer.js',
      ),
    ).toBe(false);
    expect(matcher.shouldBlock('https://www.youtube.com/generate_204')).toBe(false);
    expect(matcher.shouldBlock('https://www.youtube.com/youtubei/v1/player/ad_break?key=x')).toBe(
      false,
    );
    expect(matcher.shouldBlock('https://www.youtube.com/youtubei/v1/player?key=x')).toBe(false);
    expect(matcher.shouldBlock('https://www.youtube.com/youtubei/v1/next?key=x')).toBe(false);
    expect(matcher.shouldBlock('https://www.youtube.com/youtubei/v1/browse?key=x')).toBe(false);
    expect(matcher.shouldBlock('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(false);
    expect(matcher.shouldBlock('https://www.youtube.com/api/timedtext?v=x')).toBe(false);
    expect(
      matcher.shouldBlock('https://rr1---sn-abc.googlevideo.com/videoplayback?expire=1&itag=18'),
    ).toBe(false);
    expect(matcher.shouldBlock('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg')).toBe(false);
    expect(matcher.shouldBlock('https://www.youtube.com/static/player/xyz.js')).toBe(false);
    expect(
      matcher.shouldBlock('https://youtubei.googleapis.com/youtubei/v1/player?key=x'),
    ).toBe(false);
  });
});
