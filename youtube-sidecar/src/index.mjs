import { Innertube } from 'youtubei.js';
import { createInnertubeSession } from './innertube-session.mjs';
import { createServer } from './server.mjs';

function intEnv(name, fallback) {
  const parsed = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

const port = intEnv('PORT', 8080);
const playabilityTimeoutMs = intEnv('YOUTUBE_PLAYABILITY_TIMEOUT_MS', 2500);
const playabilityCacheSeconds = intEnv('YOUTUBE_PLAYABILITY_CACHE_SECONDS', 21600);
const upstreamPerMinute = intEnv('YOUTUBE_UPSTREAM_PER_MINUTE', 60);
const upstreamBurst = intEnv('YOUTUBE_UPSTREAM_BURST', 5);
const queueMaxWaitMs = intEnv('YOUTUBE_SEARCH_QUEUE_MAX_WAIT_MS', 2000);

const session = createInnertubeSession({ create: () => Innertube.create() });

const server = createServer({
  session,
  playabilityTimeoutMs,
  playabilityCacheSeconds,
  upstreamPerMinute,
  upstreamBurst,
  queueMaxWaitMs,
});

server.listen(port, '0.0.0.0', () => {
  console.log(`youtube-search sidecar listening on :${port}`);
  session.get().catch((error) => {
    console.error(`youtube-search warm-up failed: ${error?.message ?? error}`);
  });
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
