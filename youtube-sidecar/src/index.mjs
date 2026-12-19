import { Innertube } from 'youtubei.js';
import { createServer } from './server.mjs';

const port = Number.parseInt(process.env.PORT ?? '8080', 10);
const playabilityTimeoutMs = Number.parseInt(process.env.YOUTUBE_PLAYABILITY_TIMEOUT_MS ?? '2500', 10);

let innertubePromise = null;

function getInnertube() {
  if (!innertubePromise) {
    innertubePromise = Innertube.create().catch((error) => {
      innertubePromise = null;
      throw error;
    });
  }

  return innertubePromise;
}

const server = createServer({ getInnertube, playabilityTimeoutMs });

server.listen(port, '0.0.0.0', () => {
  console.log(`youtube-search sidecar listening on :${port}`);
  getInnertube().catch((error) => {
    console.error(`youtube-search warm-up failed: ${error?.message ?? error}`);
  });
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
