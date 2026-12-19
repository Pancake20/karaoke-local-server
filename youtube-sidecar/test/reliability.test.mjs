import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createInnertubeSession } from '../src/innertube-session.mjs';
import { PlayabilityCache } from '../src/playability-cache.mjs';
import { RateLimitError, TokenBucket, UpstreamGate } from '../src/rate-limit.mjs';
import { createServer } from '../src/server.mjs';

const flush = () => new Promise((resolve) => setImmediate(resolve));
const tick = () => new Promise((resolve) => setTimeout(resolve, 15));

class FakeClock {
  constructor(start = 0) {
    this.time = start;
    this.timers = [];
    this.nextId = 1;
  }

  now = () => this.time;
  setTimer = (fn, delay) => {
    const id = this.nextId++;
    this.timers.push({ id, at: this.time + Math.max(0, delay), fn });
    return id;
  };
  clearTimer = (id) => {
    this.timers = this.timers.filter((timer) => timer.id !== id);
  };

  async advance(ms) {
    const target = this.time + ms;
    while (true) {
      const due = this.timers
        .filter((timer) => timer.at <= target)
        .sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      this.timers = this.timers.filter((timer) => timer.id !== due.id);
      this.time = Math.max(this.time, due.at);
      due.fn();
      await flush();
    }
    this.time = target;
    await flush();
  }
}

function video(videoId) {
  return {
    video_id: videoId,
    title: { toString: () => `Lagu ${videoId}` },
    author: { name: 'Channel' },
    thumbnails: [{ url: `https://i.ytimg.com/vi/${videoId}/hq720.jpg` }],
  };
}

function loggerSpy() {
  const messages = [];
  const push = (message) => messages.push(String(message));
  return {
    messages,
    logger: { info: push, warn: push, error: push },
  };
}

async function startServer({ innertube, createInnertube, logger, ...options } = {}) {
  const server = createServer({
    getInnertube: innertube ? async () => innertube : undefined,
    createInnertube,
    logger:
      logger ??
      ({
        info() {},
        warn() {},
        error() {},
      }),
    ...options,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

function defaultInnertube({
  videos = [video('dQw4w9WgXcQ')],
  searchImpl,
  basicInfoImpl,
} = {}) {
  const searchCalls = [];
  const basicInfoCalls = [];
  return {
    searchCalls,
    basicInfoCalls,
    search: async (query, options) => {
      searchCalls.push({ query, options });
      if (searchImpl) return searchImpl(query, options);
      return { videos };
    },
    getBasicInfo: async (videoId) => {
      basicInfoCalls.push(videoId);
      if (basicInfoImpl) return basicInfoImpl(videoId);
      return { playability_status: { status: 'OK', reason: '' } };
    },
  };
}

describe('rate limiting primitives', () => {
  it('refills tokens smoothly from the configured per-minute budget', () => {
    let now = 0;
    const bucket = new TokenBucket({ perMinute: 60, burst: 2, now: () => now });

    assert.equal(bucket.tryConsume(1), true);
    assert.equal(bucket.tryConsume(1), true);
    assert.equal(bucket.tryConsume(1), false);

    now = 500;
    assert.equal(bucket.tryConsume(1), false);
    assert.equal(bucket.msUntilToken(), 500);

    now = 1000;
    assert.equal(bucket.tryConsume(1), true);
  });

  it('rejects an extra waiting job for the same device and uses a single fallback key', async () => {
    const clock = new FakeClock();
    const bucket = new TokenBucket({ perMinute: 6, burst: 1, now: clock.now });
    assert.equal(bucket.tryConsume(1), true);
    const gate = new UpstreamGate({
      bucket,
      maxWaitMs: 60000,
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    });

    const first = gate.acquire('dev-a', 60000);
    await assert.rejects(gate.acquire('dev-a', 60000), (error) => {
      assert.ok(error instanceof RateLimitError);
      assert.ok(error.retryAfterSeconds >= 1);
      return true;
    });

    await clock.advance(10000);
    await first;

    const fallbackOne = gate.acquire('', 60000);
    await assert.rejects(gate.acquire('', 60000), (error) => error instanceof RateLimitError);
    await clock.advance(10000);
    await fallbackOne;
  });
});

describe('playability cache', () => {
  it('expires entries by TTL and evicts the least recently used entry', () => {
    let now = 0;
    const cache = new PlayabilityCache({ ttlMs: 1000, maxEntries: 2, now: () => now });

    cache.set('a', false);
    cache.set('b', true);
    assert.equal(cache.get('a').blocked, false);

    cache.set('c', false);
    assert.equal(cache.get('b'), undefined);
    assert.equal(cache.get('a').blocked, false);
    assert.equal(cache.get('c').blocked, false);

    now = 1001;
    assert.equal(cache.get('a'), undefined);
  });
});

describe('search reliability server', () => {
  it('singleflights concurrent identical searches and cleans the in-flight map', async () => {
    const calls = [];
    let release;
    let started;
    const startedPromise = new Promise((resolve) => {
      started = resolve;
    });
    const blocked = new Promise((resolve) => {
      release = resolve;
    });
    const innertube = defaultInnertube({
      searchImpl: async () => {
        calls.push('search');
        started();
        await blocked;
        return { videos: [video('dQw4w9WgXcQ')] };
      },
    });
    const spy = loggerSpy();
    const { base, close } = await startServer({ innertube, logger: spy.logger });

    try {
      const first = fetch(`${base}/search?q=%20Lagu%20Dangdut%20&maxResults=3`);
      await startedPromise;
      const second = fetch(`${base}/search?q=lagu%20dangdut&maxResults=3`);
      await tick();
      release();

      const [firstResponse, secondResponse] = await Promise.all([first, second]);
      assert.equal(firstResponse.status, 200);
      assert.equal(secondResponse.status, 200);
      assert.equal((await firstResponse.json()).results.length, 1);
      assert.equal((await secondResponse.json()).results.length, 1);
      assert.equal(calls.length, 1);
      assert.equal(spy.messages.length, 1);
      assert.match(spy.messages[0], /outcome=ok/);
      assert.match(spy.messages[0], /upstream_attempts=1/);

      const third = await fetch(`${base}/search?q=lagu%20dangdut&maxResults=3`);
      assert.equal(third.status, 200);
      assert.equal(calls.length, 2);
    } finally {
      await close();
    }
  });

  it('queues a cache miss for a token and returns 429 with Retry-After when the wait expires', async () => {
    const clock = new FakeClock();
    const bucket = new TokenBucket({ perMinute: 1, burst: 1, now: clock.now });
    const innertube = defaultInnertube();
    const spy = loggerSpy();
    const { base, close } = await startServer({
      innertube,
      logger: spy.logger,
      bucket,
      queueMaxWaitMs: 2000,
      searchTimeoutMs: 120000,
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    });

    try {
      const first = await fetch(`${base}/search?q=one`);
      assert.equal(first.status, 200);

      const second = fetch(`${base}/search?q=two`);
      await tick();
      await clock.advance(2000);
      const secondResponse = await second;
      assert.equal(secondResponse.status, 429);
      const retryAfterHeader = Number(secondResponse.headers.get('retry-after'));
      const body = await secondResponse.json();
      assert.equal(body.error, 'rate_limited');
      assert.ok(Number.isInteger(body.retry_after));
      assert.ok(body.retry_after >= 1);
      assert.equal(retryAfterHeader, body.retry_after);
      assert.equal(innertube.searchCalls.length, 1);
      assert.match(spy.messages.at(-1), /outcome=rate_limited/);
      assert.match(spy.messages.at(-1), /reason=queue_timeout/);

      await clock.advance(60000);
      const third = await fetch(`${base}/search?q=three`);
      assert.equal(third.status, 200);
      assert.equal(innertube.searchCalls.length, 2);
    } finally {
      await close();
    }
  });

  it('serves a queued request after the bucket refills instead of rejecting it', async () => {
    const clock = new FakeClock();
    const bucket = new TokenBucket({ perMinute: 60, burst: 1, now: clock.now });
    const innertube = defaultInnertube();
    const { base, close } = await startServer({
      innertube,
      bucket,
      queueMaxWaitMs: 2000,
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    });

    try {
      assert.equal((await fetch(`${base}/search?q=first`)).status, 200);
      const second = fetch(`${base}/search?q=second`);
      await tick();
      await clock.advance(1000);
      assert.equal((await second).status, 200);
      assert.deepEqual(
        innertube.searchCalls.map((call) => call.query),
        ['first', 'second'],
      );
    } finally {
      await close();
    }
  });

  it('round-robins queued devices in arrival order and rejects a second waiter per device', async () => {
    const clock = new FakeClock();
    const bucket = new TokenBucket({ perMinute: 6, burst: 1, now: clock.now });
    assert.equal(bucket.tryConsume(1), true);
    const innertube = defaultInnertube();
    const { base, close } = await startServer({
      innertube,
      bucket,
      queueMaxWaitMs: 60000,
      searchTimeoutMs: 180000,
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    });

    const fire = (query, deviceKey) =>
      fetch(`${base}/search?q=${query}`, {
        headers: deviceKey ? { 'x-device-key': deviceKey } : {},
      });
    const order = [];

    try {
      const a1 = fire('a1', 'device-a').then((response) => {
        order.push('a1');
        return response;
      });
      await tick();
      const b1 = fire('b1', 'device-b').then((response) => {
        order.push('b1');
        return response;
      });
      await tick();

      const a2 = await fire('a2', 'device-a');
      assert.equal(a2.status, 429);
      assert.ok(Number((await a2.json()).retry_after) >= 1);

      await clock.advance(10000);
      assert.equal((await a1).status, 200);

      const a3 = fire('a3', 'device-a').then((response) => {
        order.push('a3');
        return response;
      });
      await tick();

      await clock.advance(10000);
      assert.equal((await b1).status, 200);
      await clock.advance(10000);
      assert.equal((await a3).status, 200);

      assert.deepEqual(order, ['a1', 'b1', 'a3']);
      assert.deepEqual(
        innertube.searchCalls.map((call) => call.query),
        ['a1', 'b1', 'a3'],
      );
    } finally {
      await close();
    }
  });

  it('charges a token for the fresh-session retry and logs attempts', async () => {
    const clock = new FakeClock();
    const bucket = new TokenBucket({ perMinute: 60, burst: 1, now: clock.now });
    const calls = [];
    let created = 0;
    const spy = loggerSpy();
    const createInnertube = async () => {
      const instance = ++created;
      return {
        search: async (query) => {
          calls.push({ instance, query });
          if (instance === 1) throw new Error('upstream down');
          return { videos: [video('dQw4w9WgXcQ')] };
        },
        getBasicInfo: async () => ({ playability_status: { status: 'OK', reason: '' } }),
      };
    };
    const { base, close } = await startServer({
      createInnertube,
      logger: spy.logger,
      bucket,
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    });

    try {
      const request = fetch(`${base}/search?q=retry`);
      await tick();
      await clock.advance(1000);
      const response = await request;
      assert.equal(response.status, 200);
      assert.equal((await response.json()).results.length, 1);
      assert.equal(created, 2);
      assert.equal(calls.length, 2);
      assert.equal(bucket.tokens, 0);
      assert.match(spy.messages.at(-1), /upstream_attempts=2/);
      assert.match(spy.messages.at(-1), /outcome=ok/);
    } finally {
      await close();
    }
  });

  it('does not clobber a newer Innertube instance when invalidating an old one', async () => {
    let created = 0;
    const instances = ['old', 'new'].map((name) => ({ name }));
    const session = createInnertubeSession({
      create: async () => instances[created++],
    });

    const old = await session.get();
    assert.equal(old.name, 'old');
    assert.equal(session.invalidate(old), true);
    const newer = await session.get();
    assert.equal(newer.name, 'new');
    assert.equal(session.invalidate(old), false);
    assert.equal(await session.get(), newer);
    assert.equal(created, 2);
  });

  it('retries once with a fresh session when typed and fallback searches return zero candidates', async () => {
    let created = 0;
    const calls = [];
    const bucket = new TokenBucket({ perMinute: 60, burst: 10 });
    const createInnertube = async () => {
      const instance = ++created;
      return {
        search: async (query, options) => {
          calls.push({ instance, query, options: options ?? null });
          if (instance === 1) return { videos: [] };
          return options?.type === 'video' ? { videos: [video('dQw4w9WgXcQ')] } : { videos: [] };
        },
        getBasicInfo: async () => ({ playability_status: { status: 'OK', reason: '' } }),
      };
    };
    const spy = loggerSpy();
    const { base, close } = await startServer({
      createInnertube,
      logger: spy.logger,
      bucket,
    });

    try {
      const response = await fetch(`${base}/search?q=lagu`);
      assert.equal(response.status, 200);
      assert.equal((await response.json()).results.length, 1);
      assert.equal(created, 2);
      assert.equal(calls.length, 3);
      assert.deepEqual(
        calls.map((call) => call.instance),
        [1, 1, 2],
      );
      assert.equal(calls[0].options.type, 'video');
      assert.equal(calls[1].options, null);
      assert.equal(calls[2].options.type, 'video');
      assert.equal(bucket.tokens, 7);
      assert.match(spy.messages.at(-1), /outcome=ok/);
      assert.match(spy.messages.at(-1), /upstream_attempts=3/);
    } finally {
      await close();
    }
  });

  it('falls back to one general search when the typed search has no videos', async () => {
    const calls = [];
    const bucket = new TokenBucket({ perMinute: 60, burst: 5 });
    const innertube = defaultInnertube({
      searchImpl: async (query, options) => {
        calls.push({ query, options });
        if (options?.type === 'video') return { videos: [] };
        return { videos: [video('dQw4w9WgXcQ')] };
      },
    });
    const spy = loggerSpy();
    const { base, close } = await startServer({ innertube, logger: spy.logger, bucket });

    try {
      const response = await fetch(`${base}/search?q=lagu`);
      assert.equal(response.status, 200);
      assert.equal((await response.json()).results.length, 1);
      assert.equal(calls.length, 2);
      assert.equal(calls[0].options.type, 'video');
      assert.equal(calls[1].options, undefined);
      assert.equal(bucket.tokens, 3);
      assert.match(spy.messages.at(-1), /outcome=ok/);
      assert.match(spy.messages.at(-1), /upstream_attempts=2/);
    } finally {
      await close();
    }
  });

  it('logs no-video empty searches separately after the fresh-session retry', async () => {
    let created = 0;
    const calls = [];
    const bucket = new TokenBucket({ perMinute: 60, burst: 10 });
    const spy = loggerSpy();
    const createInnertube = async () => {
      const instance = ++created;
      return {
        search: async (query, options) => {
          calls.push({ instance, options: options ?? null });
          return { videos: [] };
        },
        getBasicInfo: async () => ({ playability_status: { status: 'OK', reason: '' } }),
      };
    };
    const { base, close } = await startServer({
      createInnertube,
      logger: spy.logger,
      bucket,
    });

    try {
      const response = await fetch(`${base}/search?q=missing`);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { results: [] });
      assert.equal(created, 2);
      assert.equal(calls.length, 4);
      assert.equal(bucket.tokens, 6);
      assert.equal(spy.messages.length, 1);
      assert.match(spy.messages[0], /outcome=empty/);
      assert.match(spy.messages[0], /reason=no_video/);
      assert.match(spy.messages[0], /candidates=0/);
      assert.match(spy.messages[0], /upstream_attempts=4/);
    } finally {
      await close();
    }
  });

  it('does not retry when results are all dropped by playability and logs that reason', async () => {
    const bucket = new TokenBucket({ perMinute: 60, burst: 5 });
    const innertube = defaultInnertube({
      basicInfoImpl: async () => ({
        playability_status: { status: 'ERROR', reason: 'Video unavailable' },
      }),
    });
    const spy = loggerSpy();
    const { base, close } = await startServer({ innertube, logger: spy.logger, bucket });

    try {
      const response = await fetch(`${base}/search?q=blocked`);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { results: [] });
      assert.equal(innertube.searchCalls.length, 1);
      assert.equal(bucket.tokens, 4);
      assert.equal(spy.messages.length, 1);
      assert.match(spy.messages[0], /outcome=empty/);
      assert.match(spy.messages[0], /reason=playability_dropped/);
      assert.match(spy.messages[0], /playability_dropped=1/);
      assert.match(spy.messages[0], /candidates=1/);
    } finally {
      await close();
    }
  });

  it('does not retry explicit upstream rate-limit or bot-challenge errors', async () => {
    for (const failure of [
      Object.assign(new Error('Too Many Requests'), { status: 429 }),
      new Error("Sign in to confirm you're not a bot"),
    ]) {
      let created = 0;
      const calls = [];
      const bucket = new TokenBucket({ perMinute: 60, burst: 5 });
      const spy = loggerSpy();
      const createInnertube = async () => {
        const instance = ++created;
        return {
          search: async () => {
            calls.push(instance);
            throw failure;
          },
          getBasicInfo: async () => ({ playability_status: { status: 'OK', reason: '' } }),
        };
      };
      const { base, close } = await startServer({
        createInnertube,
        logger: spy.logger,
        bucket,
      });

      try {
        const response = await fetch(`${base}/search?q=challenge`);
        assert.equal(response.status, 502);
        assert.deepEqual(await response.json(), { error: 'search_failed' });
        assert.equal(created, 1);
        assert.equal(calls.length, 1);
        assert.equal(bucket.tokens, 4);
        assert.match(spy.messages.at(-1), /outcome=error/);
        assert.match(spy.messages.at(-1), /reason=upstream_error/);
      } finally {
        await close();
      }
    }
  });

  it('reuses playability decisions across queries and does not cache network errors', async () => {
    const bucket = new TokenBucket({ perMinute: 60, burst: 10 });
    const innertube = defaultInnertube();
    const spy = loggerSpy();
    const { base, close } = await startServer({ innertube, logger: spy.logger, bucket });

    try {
      assert.equal((await fetch(`${base}/search?q=one`)).status, 200);
      assert.equal((await fetch(`${base}/search?q=two`)).status, 200);
      assert.deepEqual(innertube.basicInfoCalls, ['dQw4w9WgXcQ']);
    } finally {
      await close();
    }

    const failingInfo = defaultInnertube({
      basicInfoImpl: async () => {
        throw new Error('fetch failed');
      },
    });
    const second = await startServer({ innertube: failingInfo });
    try {
      assert.equal((await fetch(`${second.base}/search?q=one`)).status, 200);
      assert.equal((await fetch(`${second.base}/search?q=two`)).status, 200);
      assert.deepEqual(failingInfo.basicInfoCalls, ['dQw4w9WgXcQ', 'dQw4w9WgXcQ']);
    } finally {
      await second.close();
    }
  });

  it('bounds the playability cache and evicts old video ids', async () => {
    const bucket = new TokenBucket({ perMinute: 60, burst: 10 });
    const videosByQuery = {
      one: [video('aaaaaaaaaaa')],
      two: [video('bbbbbbbbbbb')],
      three: [video('ccccccccccc')],
    };
    const innertube = defaultInnertube({
      searchImpl: async (query) => ({ videos: videosByQuery[query] ?? [video('aaaaaaaaaaa')] }),
    });
    const { base, close } = await startServer({
      innertube,
      bucket,
      playabilityCacheMaxEntries: 2,
    });

    try {
      for (const query of ['one', 'two', 'three', 'one']) {
        assert.equal((await fetch(`${base}/search?q=${query}`)).status, 200);
      }
      assert.deepEqual(innertube.basicInfoCalls, [
        'aaaaaaaaaaa',
        'bbbbbbbbbbb',
        'ccccccccccc',
        'aaaaaaaaaaa',
      ]);
    } finally {
      await close();
    }
  });

  it('logs one concise line without cookies, tokens, or device headers', async () => {
    const innertube = defaultInnertube();
    innertube.cookies = 'SAPISID=secret-cookie';
    innertube.token = 'secret-session-token';
    const spy = loggerSpy();
    const { base, close } = await startServer({ innertube, logger: spy.logger });

    try {
      const response = await fetch(`${base}/search?q=Lagu%20Dangdut&maxResults=3`, {
        headers: {
          cookie: 'SAPISID=secret-cookie',
          authorization: 'Bearer secret-token',
          'x-device-key': 'secret-device-key',
        },
      });
      assert.equal(response.status, 200);
      assert.equal(spy.messages.length, 1);
      const line = spy.messages[0];
      assert.match(line, /query="lagu dangdut"/);
      assert.match(line, /candidates=1/);
      assert.match(line, /playability_dropped=0/);
      assert.match(line, /results=1/);
      assert.match(line, /duration_ms=\d+/);
      assert.match(line, /upstream_attempts=1/);
      assert.match(line, /outcome=ok/);
      assert.ok(!line.includes('secret'));
    } finally {
      await close();
    }
  });
});
