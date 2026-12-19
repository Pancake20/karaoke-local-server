import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createServer } from '../src/server.mjs';

function fakeInnertube({ videos = [], fail = false, infoByClient = null } = {}) {
  const getInfoCalls = [];
  return {
    getInfoCalls,
    search: async () => {
      if (fail) throw new Error('upstream down');
      return { videos };
    },
    getBasicInfo: async () => ({ playability_status: { status: 'OK', reason: '' } }),
    getInfo: async (videoId, options = {}) => {
      getInfoCalls.push({ videoId, client: options.client });
      if (!infoByClient) throw new Error('info unavailable');
      const entry = infoByClient[options.client];
      if (entry instanceof Error) throw entry;
      if (typeof entry === 'function') return entry(videoId);
      if (!entry) throw new Error('client unavailable');
      return entry;
    },
  };
}

function streamFormat(overrides = {}) {
  return {
    url: 'https://r1.googlevideo.com/videoplayback?expire=1&sig=secret',
    itag: 18,
    mime_type: 'video/mp4; codecs="avc1.42001E, mp4a.40.2"',
    has_video: true,
    has_audio: true,
    height: 360,
    bitrate: 500_000,
    ...overrides,
  };
}

function videoInfo({ formats = [], adaptive = [], expiresInSeconds = 21_600, status = 'OK' } = {}) {
  return {
    playability_status: { status, reason: '' },
    streaming_data: {
      formats,
      adaptive_formats: adaptive,
      expires: new Date(Date.now() + expiresInSeconds * 1000),
    },
  };
}

function start(innertube, logger = { error() {} }) {
  return new Promise((resolve) => {
    const server = createServer({
      getInnertube: async () => innertube,
      logger,
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, base: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

function video(videoId) {
  return {
    video_id: videoId,
    title: { toString: () => `Lagu ${videoId}` },
    author: { name: 'Channel' },
    thumbnails: [{ url: `https://i.ytimg.com/vi/${videoId}/hq720.jpg` }],
  };
}

describe('youtube-search server', () => {
  it('reports health', async () => {
    const { server, base } = await start(fakeInnertube());

    try {
      const response = await fetch(`${base}/health`);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { status: 'ok' });
    } finally {
      server.close();
    }
  });

  it('returns search results in the contract shape', async () => {
    const { server, base } = await start(fakeInnertube({ videos: [video('dQw4w9WgXcQ')] }));

    try {
      const response = await fetch(`${base}/search?q=lagu&maxResults=3`);
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.results.length, 1);
      assert.deepEqual(body.results[0], {
        video_id: 'dQw4w9WgXcQ',
        title: 'Lagu dQw4w9WgXcQ',
        channel_title: 'Channel',
        thumbnail_url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hq720.jpg',
        youtube_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      });
    } finally {
      server.close();
    }
  });

  it('rejects an empty query', async () => {
    const { server, base } = await start(fakeInnertube());

    try {
      const response = await fetch(`${base}/search?q=`);
      assert.equal(response.status, 400);
      assert.deepEqual(await response.json(), { error: 'invalid_query' });
    } finally {
      server.close();
    }
  });

  it('returns 502 when the upstream search fails', async () => {
    const { server, base } = await start(fakeInnertube({ fail: true }));

    try {
      const response = await fetch(`${base}/search?q=lagu`);
      assert.equal(response.status, 502);
      assert.deepEqual(await response.json(), { error: 'search_failed' });
    } finally {
      server.close();
    }
  });

  it('returns 404 for unknown paths', async () => {
    const { server, base } = await start(fakeInnertube());

    try {
      const response = await fetch(`${base}/unknown`);
      assert.equal(response.status, 404);
    } finally {
      server.close();
    }
  });

  it('resolves a muxed source and prefers <=720p', async () => {
    const muxed720 = streamFormat({
      itag: 22,
      height: 720,
      url: 'https://r2.googlevideo.com/videoplayback?itag=22&sig=secret',
    });
    const muxed1080 = streamFormat({ itag: 37, height: 1080 });
    const innertube = fakeInnertube({
      infoByClient: { IOS: videoInfo({ formats: [muxed1080, muxed720] }) },
    });
    const { server, base } = await start(innertube);

    try {
      const response = await fetch(`${base}/source/dQw4w9WgXcQ`);
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.deepEqual(Object.keys(body).sort(), ['expires_at', 'mime_type', 'stream_url']);
      assert.equal(body.stream_url, muxed720.url);
      assert.equal(body.mime_type, muxed720.mime_type);
      assert.equal(typeof body.expires_at, 'string');
      assert.ok(!Number.isNaN(Date.parse(body.expires_at)));
      assert.equal(innertube.getInfoCalls.length, 1);
      assert.equal(innertube.getInfoCalls[0].client, 'IOS');
    } finally {
      server.close();
    }
  });

  it('returns an adaptive pair when no muxed format is usable', async () => {
    const adaptiveVideo720 = streamFormat({
      itag: 136,
      has_audio: false,
      height: 720,
      bitrate: 2_000_000,
      mime_type: 'video/mp4; codecs="avc1.4d401f"',
      url: 'https://r3.googlevideo.com/videoplayback?itag=136&sig=secret',
    });
    const adaptiveVideo480 = streamFormat({
      itag: 135,
      has_audio: false,
      height: 480,
      bitrate: 1_000_000,
      mime_type: 'video/mp4; codecs="avc1.4d401e"',
    });
    const adaptiveVideo1080 = streamFormat({
      itag: 137,
      has_audio: false,
      height: 1080,
      bitrate: 4_000_000,
      mime_type: 'video/mp4; codecs="avc1.640028"',
    });
    const webmVideo = streamFormat({
      itag: 248,
      has_audio: false,
      height: 720,
      mime_type: 'video/webm; codecs="vp9"',
    });
    const audio128 = streamFormat({
      itag: 140,
      has_video: false,
      height: undefined,
      bitrate: 128_000,
      mime_type: 'audio/mp4; codecs="mp4a.40.2"',
    });
    const audio256 = streamFormat({
      itag: 141,
      has_video: false,
      height: undefined,
      bitrate: 256_000,
      mime_type: 'audio/mp4; codecs="mp4a.40.2"',
      url: 'https://r4.googlevideo.com/videoplayback?itag=141&sig=secret',
    });
    const innertube = fakeInnertube({
      infoByClient: {
        IOS: videoInfo({
          formats: [streamFormat({ itag: 37, height: 1080 })],
          adaptive: [
            adaptiveVideo1080,
            adaptiveVideo480,
            adaptiveVideo720,
            webmVideo,
            audio128,
            audio256,
          ],
        }),
      },
    });
    const { server, base } = await start(innertube);

    try {
      const response = await fetch(`${base}/source/abcdefghijk`);
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.mode, 'adaptive');
      assert.equal(body.video.itag, 136);
      assert.equal(body.video.url, adaptiveVideo720.url);
      assert.equal(body.audio.itag, 141);
      assert.equal(body.audio.url, audio256.url);
      assert.equal(body.video.mime_type, adaptiveVideo720.mime_type);
      assert.equal(body.audio.mime_type, audio256.mime_type);
      assert.equal(typeof body.expires_at, 'string');
    } finally {
      server.close();
    }
  });

  it('falls back to ANDROID_VR when IOS fails', async () => {
    const innertube = fakeInnertube({
      infoByClient: {
        IOS: new Error('ios rejected'),
        ANDROID_VR: videoInfo({
          adaptive: [
            streamFormat({
              itag: 136,
              has_audio: false,
              height: 720,
              mime_type: 'video/mp4; codecs="avc1.4d401f"',
            }),
            streamFormat({
              itag: 140,
              has_video: false,
              bitrate: 128_000,
              mime_type: 'audio/mp4; codecs="mp4a.40.2"',
            }),
          ],
        }),
      },
    });
    const { server, base } = await start(innertube);

    try {
      const response = await fetch(`${base}/source/abcdefghijk`);
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.mode, 'adaptive');
      assert.deepEqual(
        innertube.getInfoCalls.map((call) => call.client),
        ['IOS', 'ANDROID_VR'],
      );
    } finally {
      server.close();
    }
  });

  it('rejects invalid video ids', async () => {
    const innertube = fakeInnertube();
    const { server, base } = await start(innertube);

    try {
      for (const id of ['short', 'dQw4w9WgXcQ%26x', 'dQw4w9WgXc%2F']) {
        const response = await fetch(`${base}/source/${id}`);
        assert.equal(response.status, 400, id);
        assert.deepEqual(await response.json(), { error: 'invalid_video_id' });
      }
      assert.equal(innertube.getInfoCalls.length, 0);
    } finally {
      server.close();
    }
  });

  it('returns 502 when every client fails', async () => {
    const innertube = fakeInnertube({
      infoByClient: {
        IOS: new Error('ios down'),
        ANDROID_VR: new Error('android down'),
      },
    });
    const { server, base } = await start(innertube);

    try {
      const response = await fetch(`${base}/source/dQw4w9WgXcQ`);
      assert.equal(response.status, 502);
      assert.deepEqual(await response.json(), { error: 'source_failed' });
    } finally {
      server.close();
    }
  });

  it('reports video_unavailable for a rejected playability status', async () => {
    const innertube = fakeInnertube({
      infoByClient: {
        IOS: videoInfo({ status: 'LOGIN_REQUIRED' }),
        ANDROID_VR: videoInfo({ status: 'LOGIN_REQUIRED' }),
      },
    });
    const { server, base } = await start(innertube);

    try {
      const response = await fetch(`${base}/source/dQw4w9WgXcQ`);
      assert.equal(response.status, 502);
      assert.deepEqual(await response.json(), { error: 'video_unavailable' });
    } finally {
      server.close();
    }
  });

  it('does not log signed provider URLs', async () => {
    const messages = [];
    const logger = {
      error: (message) => messages.push(String(message)),
      info: (message) => messages.push(String(message)),
      warn: (message) => messages.push(String(message)),
    };
    const innertube = fakeInnertube({
      infoByClient: {
        IOS: videoInfo({
          adaptive: [
            streamFormat({
              itag: 136,
              has_audio: false,
              height: 720,
              mime_type: 'video/mp4; codecs="avc1.4d401f"',
            }),
            streamFormat({
              itag: 140,
              has_video: false,
              bitrate: 128_000,
              mime_type: 'audio/mp4; codecs="mp4a.40.2"',
            }),
          ],
        }),
      },
    });
    const { server, base } = await start(innertube, logger);

    try {
      const response = await fetch(`${base}/source/dQw4w9WgXcQ`);
      assert.equal(response.status, 200);
      const joined = messages.join('\n');
      assert.ok(!joined.includes('googlevideo.com'), joined);
      assert.ok(!joined.includes('sig=secret'), joined);
      assert.ok(joined.includes('mode=adaptive'), joined);
    } finally {
      server.close();
    }
  });
});
