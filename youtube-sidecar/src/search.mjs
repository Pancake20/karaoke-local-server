const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const UNAVAILABLE_PATTERN = /private|unavailable|not available|removed|blocked|country|region|copyright|terminated/i;
const PLAYABILITY_TIMEOUT_MS = 2500;
const EXTRA_CANDIDATES = 5;

function text(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value.toString === 'function') return value.toString();
  return String(value);
}

function withTimeout(promise, timeoutMs) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return promise;

  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('playability check timed out')), timeoutMs);
  });

  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function isExplicitlyBlocked(innertube, videoId, timeoutMs) {
  if (typeof innertube.getBasicInfo !== 'function') return false;

  try {
    const info = await withTimeout(innertube.getBasicInfo(videoId), timeoutMs);
    const status = info?.playability_status?.status;
    const reason = text(info?.playability_status?.reason);

    if (status === 'ERROR') return true;

    return status === 'UNPLAYABLE' && UNAVAILABLE_PATTERN.test(reason);
  } catch (error) {
    // Only an explicit "unavailable" answer drops the result; network/timeout
    // failures leave playability unknown, as the API contract describes.
    return UNAVAILABLE_PATTERN.test(text(error?.message ?? error));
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

export async function searchVideos(innertube, query, maxResults, options = {}) {
  const playabilityTimeoutMs = options.playabilityTimeoutMs ?? PLAYABILITY_TIMEOUT_MS;
  const search = await innertube.search(query, { type: 'video' });
  const videos = Array.isArray(search?.videos) ? search.videos : [];
  const candidates = [];
  const seen = new Set();

  for (const video of videos) {
    const videoId = video?.video_id;
    if (typeof videoId !== 'string' || !VIDEO_ID_PATTERN.test(videoId) || seen.has(videoId)) continue;
    seen.add(videoId);
    candidates.push(video);
    if (candidates.length >= maxResults + EXTRA_CANDIDATES) break;
  }

  const blocked = await Promise.all(
    candidates.map((video) => isExplicitlyBlocked(innertube, video.video_id, playabilityTimeoutMs)),
  );

  return candidates
    .filter((_, index) => !blocked[index])
    .slice(0, maxResults)
    .map(toResult);
}
