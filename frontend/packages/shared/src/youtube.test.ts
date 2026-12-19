import { describe, expect, it } from 'vitest';
import {
  isValidYouTubeVideoId,
  normalizeYouTubeSearchQuery,
  normalizeYouTubeUrl,
  parseYouTubeUrl,
  youtubeThumbnailUrl,
} from './youtube';

describe('youtube helpers', () => {
  it('accepts watch, youtu.be, shorts, embed, live and bare ids', () => {
    expect(parseYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toEqual({
      videoId: 'dQw4w9WgXcQ',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    });
    expect(parseYouTubeUrl('https://youtu.be/dQw4w9WgXcQ?t=10')?.videoId).toBe('dQw4w9WgXcQ');
    expect(parseYouTubeUrl('https://www.youtube.com/shorts/dQw4w9WgXcQ')?.videoId).toBe('dQw4w9WgXcQ');
    expect(parseYouTubeUrl('https://www.youtube.com/embed/dQw4w9WgXcQ')?.videoId).toBe('dQw4w9WgXcQ');
    expect(parseYouTubeUrl('https://www.youtube.com/live/dQw4w9WgXcQ')?.videoId).toBe('dQw4w9WgXcQ');
    expect(parseYouTubeUrl('https://m.youtube.com/watch?v=dQw4w9WgXcQ&feature=share')?.videoId).toBe(
      'dQw4w9WgXcQ',
    );
    expect(parseYouTubeUrl('dQw4w9WgXcQ')).toEqual({
      videoId: 'dQw4w9WgXcQ',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    });
  });

  it('rejects non-YouTube hosts and malformed ids', () => {
    expect(parseYouTubeUrl('https://vimeo.com/12345')).toBeNull();
    expect(parseYouTubeUrl('https://evil.example/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseYouTubeUrl('https://www.youtube.com/watch?v=short')).toBeNull();
    expect(parseYouTubeUrl('not a url')).toBeNull();
    expect(parseYouTubeUrl('')).toBeNull();
  });

  it('validates and normalizes ids, urls and thumbnails', () => {
    expect(isValidYouTubeVideoId('dQw4w9WgXcQ')).toBe(true);
    expect(isValidYouTubeVideoId('dQw4w9WgXc')).toBe(false);
    expect(normalizeYouTubeUrl('dQw4w9WgXcQ')).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(youtubeThumbnailUrl('dQw4w9WgXcQ')).toBe('https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
  });

  it('normalizes search queries and enforces the 100 character limit', () => {
    expect(normalizeYouTubeSearchQuery('  lagu   pop indonesia ')).toBe('lagu pop indonesia');
    expect(normalizeYouTubeSearchQuery('   ')).toBeNull();
    expect(normalizeYouTubeSearchQuery('a'.repeat(101))).toBeNull();
    expect(normalizeYouTubeSearchQuery('a'.repeat(100))).toHaveLength(100);
  });
});
