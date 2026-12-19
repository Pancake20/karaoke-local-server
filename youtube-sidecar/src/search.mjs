import { PlayabilityCache } from './playability-cache.mjs';
import { RateLimitError } from './rate-limit.mjs';

const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const UNAVAILABLE_PATTERN = /private|unavailable|not available|removed|blocked|country|region|copyright|terminated/i;
const RATE_LIMIT_PATTERN = /(^|\D)429(\D|$)|too many requests|rate.?limit|not a bot|confirm you(?:'|’)?re not a bot/i;
const PLAYABILITY_TIMEOUT_MS = 2500;
const EXTRA_CANDIDATES = 5;

export function normalizeQuery(query) {
  return String(query ?? '').trim().replace(/\s+/g, ' ');
}

export function searchKey(query, maxResults) {
  return `${String(query ?? '').trim().toLowerCase()}|${maxResults}`;
}

export function isExplicitRateLimitError(error) {
  if (!error) return false;

  const statuses = [
    error.status,
    error.statusCode,
    error.response?.status,
    error.response?.statusCode,
    error.cause?.status,
  ];
  if (statuses.some((status) => Number(status) === 429)) return true;

  const message = `${error.name ?? ''} ${error.message ?? ''} ${error.cause?.message ?? ''}`;
  return RATE_LIMIT_PATTERN.test(message);
}

function text(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value.toString === 'function') return value.toString();
  return String(value);
}

function withTimeout(promise, timeoutMs, message) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return promise;

  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error(message);
      error.isTimeout = true;
      reject(error);
    }, timeoutMs);
  });

  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function checkPlayability(innertube, videoId, timeoutMs, cache) {
  const cached = cache?.get(videoId);
  if (cached) {
    return { blocked: cached.blocked, cacheable: true, cached: true };
  }

  if (typeof innertube.getBasicInfo !== 'function') {
    return { blocked: false, cacheable: false, cached: false };
  }

  try {
    const info = await withTimeout(
      innertube.getBasicInfo(videoId),
      timeoutMs,
      'playability check timed out',
    );
    const status = info?.playability_status?.status;
    const reason = text(info?.playability_status?.reason);

    if (status === 'ERROR') {
      cache?.set(videoId, true);
      return { blocked: true, cacheable: true, cached: false };
    }

    const blocked = status === 'UNPLAYABLE' && UNAVAILABLE_PATTERN.test(reason);
    cache?.set(videoId, blocked);
    return { blocked, cacheable: true, cached: false };
  } catch (error) {
    // Only an explicit "unavailable" answer drops the result; network/timeout
    // failures leave playability unknown, as the API contract describes.
    if (error?.isTimeout) {
      return { blocked: false, cacheable: false, cached: false };
    }

    const message = text(error?.message ?? error);
    if (UNAVAILABLE_PATTERN.test(message)) {
      cache?.set(videoId, true);
      return { blocked: true, cacheable: true, cached: false };
    }

    return { blocked: false, cacheable: false, cached: false };
  }
}

function thumbnailUrl(video) {
  const thumbnails = Array.isArray(video.thumbnails) ? video.thumbnails : [];

  for (const thumbnail of thumbnails) {
    const url = thumbnail?.url;
    if (typeof url !== 'string' || url === '') continue;
    if (url.startsWith('https://')) return url;
    if (url.startsWith('//')) return `https:${url}`;
  }

  return `https://img.youtube.com/vi/${video.video_id}/hqdefault.jpg`;
}

function toResult(video) {
  return {
    video_id: video.video_id,
    title: text(video.title),
    channel_title: text(video.author?.name),
    thumbnail_url: thumbnailUrl(video),
    youtube_url: `https://www.youtube.com/watch?v=${video.video_id}`,
  };
}

function extractCandidates(payload, maxResults) {
  const videos = Array.isArray(payload?.videos) ? payload.videos : [];
  const candidates = [];
  const seen = new Set();

  for (const video of videos) {
    const videoId = video?.video_id;
    if (typeof videoId !== 'string' || !VIDEO_ID_PATTERN.test(videoId) || seen.has(videoId)) continue;
    seen.add(videoId);
    candidates.push(video);
    if (candidates.length >= maxResults + EXTRA_CANDIDATES) break;
  }

  return candidates;
}

export async function searchAttempt(innertube, query, maxResults, options = {}) {
  const playabilityTimeoutMs = options.playabilityTimeoutMs ?? PLAYABILITY_TIMEOUT_MS;
  const cache = options.playabilityCache ?? null;
  const acquireToken = options.acquireToken ?? (async () => {});
  const getCallTimeoutMs = () =>
    typeof options.getCallTimeoutMs === 'function'
      ? options.getCallTimeoutMs()
      : options.callTimeoutMs;
  let fallbackTried = false;
  let candidates = [];

  await acquireToken();
  const typed = await withTimeout(
    innertube.search(query, { type: 'video' }),
    getCallTimeoutMs(),
    'upstream search timed out',
  );
  candidates = extractCandidates(typed, maxResults);

  if (candidates.length === 0) {
    fallbackTried = true;
    await acquireToken();
    const general = await withTimeout(
      innertube.search(query),
      getCallTimeoutMs(),
      'upstream search timed out',
    );
    candidates = extractCandidates(general, maxResults);
  }

  const checks = await Promise.all(
    candidates.map((video) =>
      checkPlayability(innertube, video.video_id, playabilityTimeoutMs, cache),
    ),
  );

  const playabilityDropped = checks.filter((check) => check.blocked).length;
  const results = candidates
    .filter((_, index) => !checks[index].blocked)
    .slice(0, maxResults)
    .map(toResult);

  return {
    results,
    candidates: candidates.length,
    playabilityDropped,
    fallbackTried,
    noVideo: candidates.length === 0,
  };
}

export async function searchVideos(innertube, query, maxResults, options = {}) {
  const outcome = await searchAttempt(innertube, query, maxResults, options);
  return outcome.results;
}

export async function searchWithRetry({
  session,
  query,
  maxResults,
  acquireToken,
  options = {},
  onUpstreamAttempt,
}) {
  const stats = { upstreamAttempts: 0 };
  let lastError = null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    let innertube;
    try {
      innertube = await session.get();
    } catch (error) {
      lastError = error;
      if (attempt === 0) continue;
      throw error;
    }

    try {
      const outcome = await searchAttempt(innertube, query, maxResults, {
        ...options,
        acquireToken: async () => {
          if (acquireToken) await acquireToken();
          stats.upstreamAttempts += 1;
          onUpstreamAttempt?.(stats.upstreamAttempts);
        },
      });

      if (outcome.candidates === 0 && attempt === 0) {
        session.invalidate?.(innertube);
        continue;
      }

      return { ...outcome, upstreamAttempts: stats.upstreamAttempts };
    } catch (error) {
      if (error instanceof RateLimitError) {
        if (error && typeof error === 'object') error.upstreamAttempts = stats.upstreamAttempts;
        throw error;
      }

      lastError = error;
      if (isExplicitRateLimitError(error)) {
        if (error && typeof error === 'object') error.upstreamAttempts = stats.upstreamAttempts;
        throw error;
      }

      if (attempt === 0) {
        session.invalidate?.(innertube);
        continue;
      }

      if (error && typeof error === 'object') error.upstreamAttempts = stats.upstreamAttempts;
      throw error;
    }
  }

  throw lastError ?? new Error('search failed');
}

export { PlayabilityCache };
