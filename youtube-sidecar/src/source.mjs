// Resolusi sumber playback YouTube untuk Room Client.
// Modul ini murni (tanpa HTTP) agar mudah diuji; URL bertanda tangan provider
// tidak pernah dicatat ke log.

const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const CLIENTS = ['IOS', 'ANDROID_VR'];
const MAX_VIDEO_HEIGHT = 720;

export class SourceError extends Error {
  constructor(code, message, status = 502) {
    super(message);
    this.name = 'SourceError';
    this.code = code;
    this.status = status;
  }
}

export function isValidVideoId(videoId) {
  return typeof videoId === 'string' && VIDEO_ID_PATTERN.test(videoId);
}

function isHttpsUrl(value) {
  if (typeof value !== 'string') return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function isMuxedFormat(format) {
  if (!format || !format.has_video || !format.has_audio) return false;
  if (typeof format.mime_type !== 'string' || !format.mime_type.startsWith('video/mp4')) return false;
  if (!format.mime_type.includes('avc1') || !format.mime_type.includes('mp4a')) return false;
  if (typeof format.height !== 'number' || format.height <= 0 || format.height > MAX_VIDEO_HEIGHT) {
    return false;
  }
  return isHttpsUrl(format.url);
}

function isAdaptiveVideoFormat(format) {
  if (!format || !format.has_video || format.has_audio) return false;
  if (typeof format.mime_type !== 'string' || !format.mime_type.startsWith('video/mp4')) return false;
  if (!format.mime_type.includes('avc1')) return false;
  if (typeof format.height !== 'number' || format.height <= 0 || format.height > MAX_VIDEO_HEIGHT) {
    return false;
  }
  return isHttpsUrl(format.url);
}

function isAdaptiveAudioFormat(format) {
  if (!format || !format.has_audio || format.has_video) return false;
  if (typeof format.mime_type !== 'string' || !format.mime_type.startsWith('audio/mp4')) return false;
  return isHttpsUrl(format.url);
}

function videoRank(format) {
  const height = typeof format.height === 'number' ? format.height : 0;
  const bitrate = typeof format.bitrate === 'number' ? format.bitrate : 0;
  return height * 1_000_000 + bitrate;
}

function audioRank(format) {
  return typeof format.bitrate === 'number' ? format.bitrate : 0;
}

function pickBest(formats, predicate, rank) {
  const candidates = (Array.isArray(formats) ? formats : []).filter(predicate);
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => rank(b) - rank(a));
  return candidates[0];
}

function formatRef(format) {
  return {
    url: format.url,
    itag: format.itag,
    mime_type: format.mime_type,
  };
}

function expiresAt(streaming) {
  const expires = streaming?.expires;
  if (!(expires instanceof Date) || Number.isNaN(expires.getTime())) {
    throw new SourceError('source_unavailable', 'Masa berlaku stream tidak tersedia');
  }
  return expires.toISOString();
}

/**
 * Memilih satu sumber playback dari VideoInfo YouTube.js: format muxed bila
 * tersedia, jika tidak pasangan video H.264 <=720p + audio AAC terbaik.
 */
export function selectSource(info) {
  const status = info?.playability_status?.status;
  if (status && status !== 'OK') {
    throw new SourceError('video_unavailable', `Status pemutaran ${status}`);
  }
  const streaming = info?.streaming_data;
  if (!streaming) {
    throw new SourceError('source_unavailable', 'Streaming data tidak tersedia');
  }

  const expires = expiresAt(streaming);

  const muxed = pickBest(streaming.formats, isMuxedFormat, videoRank);
  if (muxed) {
    return {
      stream_url: muxed.url,
      mime_type: muxed.mime_type,
      expires_at: expires,
    };
  }

  const video = pickBest(streaming.adaptive_formats, isAdaptiveVideoFormat, videoRank);
  const audio = pickBest(streaming.adaptive_formats, isAdaptiveAudioFormat, audioRank);
  if (!video || !audio) {
    throw new SourceError('source_unavailable', 'Format video/audio tidak tersedia');
  }

  return {
    mode: 'adaptive',
    audio: formatRef(audio),
    video: formatRef(video),
    expires_at: expires,
  };
}

/**
 * Mencoba klien IOS lalu ANDROID_VR. Kegagalan satu klien tidak menggagalkan
 * permintaan selama klien lain menghasilkan format yang layak.
 */
export async function resolveSource(innertube, videoId, { logger } = {}) {
  let lastError = null;
  for (const client of CLIENTS) {
    try {
      const info = await innertube.getInfo(videoId, { client });
      const source = selectSource(info);
      const mode = source.mode ?? 'muxed';
      logger?.info?.(
        `source resolved video=${videoId} client=${client} mode=${mode}` +
          (mode === 'adaptive'
            ? ` video_itag=${source.video.itag} audio_itag=${source.audio.itag}`
            : ''),
      );
      return source;
    } catch (error) {
      lastError = error;
      logger?.warn?.(
        `source resolve failed video=${videoId} client=${client}: ${error?.message ?? error}`,
      );
    }
  }

  if (lastError instanceof SourceError && lastError.code === 'video_unavailable') {
    throw lastError;
  }
  throw new SourceError('source_failed', lastError?.message ?? 'Gagal me-resolve sumber');
}
