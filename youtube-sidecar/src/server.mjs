import { createServer as createHttpServer } from 'node:http';
import { createInnertubeSession } from './innertube-session.mjs';
import { PlayabilityCache } from './playability-cache.mjs';
import { RateLimitError, TokenBucket, UpstreamGate } from './rate-limit.mjs';
import { normalizeQuery, searchKey, searchWithRetry } from './search.mjs';
import { isValidVideoId, resolveSource, SourceError } from './source.mjs';

const DEFAULT_MAX_RESULTS = 5;
const MAX_RESULTS_LIMIT = 10;
const PLAYABILITY_TIMEOUT_MS = 2500;
const PLAYABILITY_CACHE_SECONDS = 21600;
const PLAYABILITY_CACHE_MAX_ENTRIES = 500;
const UPSTREAM_PER_MINUTE = 60;
const UPSTREAM_BURST = 5;
const QUEUE_MAX_WAIT_MS = 2000;
const SEARCH_TIMEOUT_MS = 12000;

function sendJson(response, status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
    ...extraHeaders,
  });
  response.end(payload);
}

function parseMaxResults(raw) {
  const parsed = Number.parseInt(raw ?? '', 10);
  if (!Number.isFinite(parsed)) return DEFAULT_MAX_RESULTS;
  return Math.min(MAX_RESULTS_LIMIT, Math.max(1, parsed));
}

function logSearch(logger, level, fields) {
  const normalized = normalizeQuery(fields.query).toLowerCase();
  const parts = [
    'youtube-search search',
    `query=${JSON.stringify(normalized)}`,
    `candidates=${fields.candidates}`,
    `playability_dropped=${fields.playabilityDropped}`,
    `results=${fields.results}`,
    `duration_ms=${fields.durationMs}`,
    `upstream_attempts=${fields.upstreamAttempts}`,
    `outcome=${fields.outcome}`,
  ];
  if (fields.reason) parts.push(`reason=${fields.reason}`);

  const line = parts.join(' ');
  const fn = logger?.[level] ?? logger?.info ?? logger?.warn ?? logger?.error ?? logger?.log;
  if (typeof fn === 'function') fn.call(logger, line);
}

function resolveSession({ session, createInnertube, getInnertube, invalidateInnertube }) {
  if (session) return session;
  if (createInnertube) return createInnertubeSession({ create: createInnertube });
  if (getInnertube) {
    return {
      get: getInnertube,
      invalidate: (instance) =>
        typeof invalidateInnertube === 'function' ? invalidateInnertube(instance) : false,
    };
  }
  throw new Error('createServer requires getInnertube, createInnertube, or session');
}

export function createServer({
  getInnertube,
  invalidateInnertube,
  createInnertube,
  session: providedSession,
  playabilityTimeoutMs = PLAYABILITY_TIMEOUT_MS,
  playabilityCacheSeconds = PLAYABILITY_CACHE_SECONDS,
  playabilityCacheMaxEntries = PLAYABILITY_CACHE_MAX_ENTRIES,
  upstreamPerMinute = UPSTREAM_PER_MINUTE,
  upstreamBurst = UPSTREAM_BURST,
  queueMaxWaitMs = QUEUE_MAX_WAIT_MS,
  searchTimeoutMs = SEARCH_TIMEOUT_MS,
  now = () => Date.now(),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  bucket,
  gate,
  playabilityCache,
  logger = console,
} = {}) {
  const session = resolveSession({
    session: providedSession,
    createInnertube,
    getInnertube,
    invalidateInnertube,
  });

  const tokenBucket =
    bucket ??
    new TokenBucket({
      perMinute: upstreamPerMinute,
      burst: upstreamBurst,
      now,
    });
  const upstreamGate =
    gate ??
    new UpstreamGate({
      bucket: tokenBucket,
      maxWaitMs: queueMaxWaitMs,
      now,
      setTimer,
      clearTimer,
    });
  const playability = playabilityCache ?? new PlayabilityCache({
    ttlMs: Math.max(0, Number(playabilityCacheSeconds) || 0) * 1000,
    maxEntries: playabilityCacheMaxEntries,
    now,
  });

  const inFlightSearches = new Map();

  async function runSearchJob({ query, maxResults, deviceKey, startedAt }) {
    const overallDeadline = startedAt + searchTimeoutMs;
    let attempts = 0;

    try {
      const outcome = await searchWithRetry({
        session,
        query,
        maxResults,
        acquireToken: () =>
          upstreamGate.acquire(
            deviceKey,
            Math.min(now() + upstreamGate.maxWaitMs, overallDeadline),
          ),
        onUpstreamAttempt: (count) => {
          attempts = count;
        },
        options: {
          playabilityTimeoutMs,
          playabilityCache: playability,
          getCallTimeoutMs: () => Math.max(1, overallDeadline - now()),
        },
      });

      const durationMs = Math.max(0, now() - startedAt);
      const outcomeLabel = outcome.results.length > 0 ? 'ok' : 'empty';
      const reason =
        outcomeLabel === 'empty'
          ? outcome.candidates === 0
            ? 'no_video'
            : 'playability_dropped'
          : '';

      logSearch(logger, outcomeLabel === 'ok' ? 'info' : 'warn', {
        query,
        candidates: outcome.candidates,
        playabilityDropped: outcome.playabilityDropped,
        results: outcome.results.length,
        durationMs,
        upstreamAttempts: outcome.upstreamAttempts,
        outcome: outcomeLabel,
        reason,
      });

      return { status: 200, body: { results: outcome.results } };
    } catch (error) {
      const durationMs = Math.max(0, now() - startedAt);
      const upstreamAttempts = error?.upstreamAttempts ?? attempts;

      if (error instanceof RateLimitError) {
        logSearch(logger, 'warn', {
          query,
          candidates: 0,
          playabilityDropped: 0,
          results: 0,
          durationMs,
          upstreamAttempts,
          outcome: 'rate_limited',
          reason: error.reason,
        });

        return {
          status: 429,
          headers: { 'retry-after': String(error.retryAfterSeconds) },
          body: { error: 'rate_limited', retry_after: error.retryAfterSeconds },
        };
      }

      logSearch(logger, 'error', {
        query,
        candidates: 0,
        playabilityDropped: 0,
        results: 0,
        durationMs,
        upstreamAttempts,
        outcome: 'error',
        reason: 'upstream_error',
      });

      return { status: 502, body: { error: 'search_failed' } };
    }
  }

  return createHttpServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? '/', 'http://localhost');

      if (request.method === 'GET' && url.pathname === '/health') {
        sendJson(response, 200, { status: 'ok' });
        return;
      }

      if (request.method === 'GET' && url.pathname === '/search') {
        const query = (url.searchParams.get('q') ?? '').trim();

        if (query === '') {
          sendJson(response, 400, { error: 'invalid_query' });
          return;
        }

        const maxResults = parseMaxResults(url.searchParams.get('maxResults'));
        const deviceKey = String(request.headers['x-device-key'] ?? '').trim();
        const key = searchKey(query, maxResults);
        const startedAt = now();

        let job = inFlightSearches.get(key);
        if (!job) {
          job = runSearchJob({ query, maxResults, deviceKey, startedAt });
          inFlightSearches.set(key, job);
          const cleanup = () => {
            if (inFlightSearches.get(key) === job) inFlightSearches.delete(key);
          };
          job.then(cleanup, cleanup);
        }

        const result = await job;
        sendJson(response, result.status, result.body, result.headers);
        return;
      }

      const sourceMatch = request.method === 'GET' ? /^\/source\/([^/]+)$/.exec(url.pathname) : null;
      if (sourceMatch) {
        let videoId;
        try {
          videoId = decodeURIComponent(sourceMatch[1]);
        } catch {
          sendJson(response, 400, { error: 'invalid_video_id' });
          return;
        }
        if (!isValidVideoId(videoId)) {
          sendJson(response, 400, { error: 'invalid_video_id' });
          return;
        }

        try {
          const innertube = await session.get();
          const source = await resolveSource(innertube, videoId, { logger });
          sendJson(response, 200, source);
        } catch (error) {
          const status = error instanceof SourceError ? error.status : 502;
          const code = error instanceof SourceError ? error.code : 'source_failed';
          logger.error?.(`youtube-search source failed video=${videoId}: ${error?.message ?? error}`);
          sendJson(response, status, { error: code });
        }
        return;
      }

      sendJson(response, 404, { error: 'not_found' });
    } catch (error) {
      logger.error?.(`youtube-search request failed: ${error?.message ?? error}`);
      sendJson(response, 500, { error: 'internal_error' });
    }
  });
}
