export const YOUTUBE_VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
  'youtu.be',
  'www.youtu.be',
]);

export interface ParsedYouTube {
  videoId: string;
  /** Canonical watch URL understood by the local server. */
  url: string;
}

export function isValidYouTubeVideoId(value: string): boolean {
  return YOUTUBE_VIDEO_ID_PATTERN.test(value);
}

export function normalizeYouTubeUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

export function youtubeThumbnailUrl(videoId: string): string {
  return `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;
}

/**
 * Accepts a bare 11-char video id or any common YouTube URL
 * (watch, youtu.be, shorts, embed, live). Returns null for anything else.
 */
export function parseYouTubeUrl(input: string): ParsedYouTube | null {
  const value = input.trim();
  if (!value) return null;

  if (isValidYouTubeVideoId(value)) {
    return { videoId: value, url: normalizeYouTubeUrl(value) };
  }

  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;

  const host = parsed.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(host)) return null;

  let videoId: string | null = null;

  if (host === 'youtu.be' || host === 'www.youtu.be') {
    videoId = parsed.pathname.split('/').filter(Boolean)[0] ?? null;
  } else if (parsed.pathname === '/watch') {
    videoId = parsed.searchParams.get('v');
  } else {
    const segments = parsed.pathname.split('/').filter(Boolean);
    const [prefix, id] = segments;
    if (prefix && ['shorts', 'embed', 'live', 'v'].includes(prefix) && id) {
      videoId = id;
    }
  }

  if (!videoId || !isValidYouTubeVideoId(videoId)) return null;
  return { videoId, url: normalizeYouTubeUrl(videoId) };
}

export function isYouTubeUrl(input: string): boolean {
  return parseYouTubeUrl(input) !== null;
}

/** Trims and collapses whitespace; null when empty or over the server limit (100 chars). */
export function normalizeYouTubeSearchQuery(input: string, maxLength = 100): string | null {
  const query = input.trim().replace(/\s+/g, ' ');
  if (!query || query.length > maxLength) return null;
  return query;
}
