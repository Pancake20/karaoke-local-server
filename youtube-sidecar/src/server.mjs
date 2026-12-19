import { createServer as createHttpServer } from 'node:http';
import { searchVideos } from './search.mjs';
import { isValidVideoId, resolveSource, SourceError } from './source.mjs';

const DEFAULT_MAX_RESULTS = 5;
const MAX_RESULTS_LIMIT = 10;
const PLAYABILITY_TIMEOUT_MS = 2500;

function sendJson(response, status, body) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
  });
  response.end(payload);
}

function parseMaxResults(raw) {
  const parsed = Number.parseInt(raw ?? '', 10);
  if (!Number.isFinite(parsed)) return DEFAULT_MAX_RESULTS;
  return Math.min(MAX_RESULTS_LIMIT, Math.max(1, parsed));
}

export function createServer({ getInnertube, playabilityTimeoutMs = PLAYABILITY_TIMEOUT_MS, logger = console }) {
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
        try {
          const innertube = await getInnertube();
          const results = await searchVideos(innertube, query, maxResults, { playabilityTimeoutMs });
          sendJson(response, 200, { results });
        } catch (error) {
          logger.error?.(`youtube-search search failed: ${error?.message ?? error}`);
          sendJson(response, 502, { error: 'search_failed' });
        }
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
          const innertube = await getInnertube();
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
