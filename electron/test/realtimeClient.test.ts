import { describe, expect, it } from 'vitest';
import {
  RealtimeClient,
  buildRealtimeUrl,
  computeReconnectDelay,
  parsePusherData,
  parsePusherMessage,
  type RealtimeClientOptions,
} from '../main/realtimeClient';
import type { RealtimeStatus } from '../shared/ipc';
import { createFakeSocketClass, createFakeTimers, flushPromises } from './helpers';

describe('protokol Pusher helpers', () => {
  it('parsePusherMessage menerima string maupun objek dan mengurai data JSON', () => {
    expect(
      parsePusherMessage(
        JSON.stringify({
          event: 'room.state',
          channel: 'private-room.r1',
          data: JSON.stringify({ room: { id: 'r1' } }),
        }),
      ),
    ).toEqual({
      event: 'room.state',
      channel: 'private-room.r1',
      data: { room: { id: 'r1' } },
    });
    expect(parsePusherMessage({ event: 'x', data: 'plain' })).toEqual({ event: 'x', data: 'plain' });
    expect(parsePusherMessage('bukan json')).toBeNull();
    expect(parsePusherMessage({ data: {} })).toBeNull();
    expect(parsePusherMessage([])).toBeNull();
  });

  it('parsePusherData mengembalikan data non-string apa adanya', () => {
    expect(parsePusherData({ a: 1 })).toEqual({ a: 1 });
    expect(parsePusherData('')).toBe('');
    expect(parsePusherData('{"a":1}')).toEqual({ a: 1 });
  });

  it('buildRealtimeUrl menyusun URL websocket Pusher', () => {
    expect(buildRealtimeUrl('ws://127.0.0.1:8083/', 'abc')).toBe(
      'ws://127.0.0.1:8083/app/abc?protocol=7&client=js&version=8.4.0',
    );
    expect(buildRealtimeUrl('wss://rt.example.com/app/xyz', 'abc')).toBe(
      'wss://rt.example.com/app/xyz',
    );
  });

  it('computeReconnectDelay exponential backoff dengan batas atas dan jitter', () => {
    expect(computeReconnectDelay(0, { random: () => 0 })).toBe(1000);
    expect(computeReconnectDelay(1, { random: () => 0 })).toBe(2000);
    expect(computeReconnectDelay(2, { random: () => 0 })).toBe(4000);
    expect(computeReconnectDelay(10, { random: () => 0 })).toBe(30000);
    expect(computeReconnectDelay(0, { random: () => 1 })).toBe(1200);
    expect(computeReconnectDelay(10, { random: () => 1, maxDelayMs: 30000 })).toBe(30000);
    expect(computeReconnectDelay(-3, { random: () => 0, baseDelayMs: 500, maxDelayMs: 5000 })).toBe(
      500,
    );
  });
});

function makeClient(overrides: Partial<RealtimeClientOptions> = {}) {
  const fake = createFakeSocketClass();
  const timers = createFakeTimers();
  const statuses: RealtimeStatus[] = [];
  const events: Array<[string, unknown]> = [];
  const authCalls: Array<[string, string]> = [];
  const rejections: number[] = [];
  const authFailures: string[] = [];
  let connected = 0;
  const client = new RealtimeClient({
    wsUrl: 'ws://127.0.0.1:8083',
    key: 'test-key',
    channelName: 'private-room.r1',
    authorize: async (socketId, channel) => {
      authCalls.push([socketId, channel]);
      return 'key:sig';
    },
    onEvent: (event, data) => events.push([event, data]),
    onStatus: (status) => statuses.push(status),
    onConnected: () => {
      connected += 1;
    },
    onAuthFailure: (message) => authFailures.push(message),
    onRejected: (code) => rejections.push(code),
    WebSocketImpl: fake.WebSocketImpl,
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
    random: () => 0,
    ...overrides,
  });
  return {
    client,
    fake,
    timers,
    statuses,
    events,
    authCalls,
    rejections,
    authFailures,
    connectedCount: () => connected,
  };
}

async function subscribeSocket(
  ctx: ReturnType<typeof makeClient>,
  socketIndex = 0,
): Promise<void> {
  const ws = ctx.fake.sockets[socketIndex];
  ws.emitMessage({
    event: 'pusher:connection_established',
    data: JSON.stringify({ socket_id: '123.456', activity_timeout: 30 }),
  });
  await flushPromises();
  ws.emitMessage({
    event: 'pusher_internal:subscription_succeeded',
    channel: 'private-room.r1',
    data: '{}',
  });
}

describe('RealtimeClient', () => {
  it('handshake: connect → connection_established → auth → subscribe → connected → event', async () => {
    const ctx = makeClient();
    ctx.client.start();
    expect(ctx.fake.sockets).toHaveLength(1);
    const ws = ctx.fake.sockets[0];
    expect(ws.url).toBe('ws://127.0.0.1:8083/app/test-key?protocol=7&client=js&version=8.4.0');
    expect(ctx.statuses).toEqual(['connecting']);

    ws.emitMessage({
      event: 'pusher:connection_established',
      data: JSON.stringify({ socket_id: '123.456', activity_timeout: 30 }),
    });
    await flushPromises();
    expect(ctx.authCalls).toEqual([['123.456', 'private-room.r1']]);
    expect(ws.sent.map((s) => JSON.parse(s))).toContainEqual({
      event: 'pusher:subscribe',
      data: { auth: 'key:sig', channel: 'private-room.r1' },
    });

    ws.emitMessage({
      event: 'pusher_internal:subscription_succeeded',
      channel: 'private-room.r1',
      data: '{}',
    });
    expect(ctx.statuses).toEqual(['connecting', 'connected']);
    expect(ctx.connectedCount()).toBe(1);
    expect(ctx.client.getStatus()).toBe('connected');

    ws.emitMessage({
      event: 'room.state',
      channel: 'private-room.r1',
      data: JSON.stringify({ room: { id: 'r1' } }),
    });
    expect(ctx.events).toEqual([['room.state', { room: { id: 'r1' } }]]);

    ws.emitMessage({ event: 'room.state', channel: 'private-room.other', data: '{}' });
    ws.emitMessage({ event: 'pusher_internal:member_added', channel: 'private-room.r1', data: '{}' });
    expect(ctx.events).toHaveLength(1);

    ws.emitMessage({ event: 'pusher:ping', data: '{}' });
    expect(ws.sent.map((s) => JSON.parse(s))).toContainEqual({ event: 'pusher:pong', data: {} });

    ctx.client.stop();
    expect(ctx.client.getStatus()).toBe('disabled');
    expect(ws.closed[0]).toMatchObject({ code: 1000 });
    expect(ctx.timers.pending.size).toBe(0);
  });

  it('putus koneksi menjadwalkan reconnect dengan backoff dan reset attempt setelah subscribe', async () => {
    const ctx = makeClient();
    ctx.client.start();
    const ws1 = ctx.fake.sockets[0];
    await subscribeSocket(ctx);
    ws1.emitClose();
    expect(ctx.statuses).toContain('disconnected');
    const retry1 = ctx.timers.runNext();
    expect(retry1?.ms).toBe(1000);
    expect(ctx.fake.sockets).toHaveLength(2);

    ctx.fake.sockets[1].emitClose();
    const retry2 = ctx.timers.runNext();
    expect(retry2?.ms).toBe(2000);
    expect(ctx.fake.sockets).toHaveLength(3);

    await subscribeSocket(ctx, 2);
    ctx.fake.sockets[2].emitClose();
    const retry3 = ctx.timers.runNext();
    expect(retry3?.ms).toBe(1000);
    ctx.client.stop();
  });

  it('otorisasi gagal memanggil onAuthFailure dan menjadwalkan reconnect', async () => {
    const ctx = makeClient({
      authorize: async () => {
        throw new Error('403 ditolak');
      },
    });
    ctx.client.start();
    const ws = ctx.fake.sockets[0];
    ws.emitMessage({
      event: 'pusher:connection_established',
      data: JSON.stringify({ socket_id: '1.2' }),
    });
    await flushPromises();
    expect(ctx.authFailures).toEqual(['403 ditolak']);
    expect(ws.closed[0]).toMatchObject({ code: 4001 });
    expect(ctx.timers.nextEntry()?.ms).toBe(1000);
    expect(ctx.timers.entries()).toHaveLength(1);
    ctx.client.stop();
  });

  it('subscription_error, pusher:error 400x, dan socket_id hilang memicu reconnect + onRejected', async () => {
    const ctx = makeClient();
    ctx.client.start();
    const ws = ctx.fake.sockets[0];
    ws.emitMessage({ event: 'pusher:connection_established', data: JSON.stringify({ socket_id: '1.2' }) });
    await flushPromises();
    ws.emitMessage({
      event: 'pusher_internal:subscription_error',
      channel: 'private-room.r1',
      data: '{}',
    });
    expect(ctx.rejections).toContain(4001);
    expect(ws.closed[0]).toMatchObject({ code: 4001 });

    const second = ctx.timers.runNext();
    expect(second?.ms).toBe(1000);
    const ws2 = ctx.fake.sockets[1];
    expect(ws2).toBeDefined();
    ws2.emitMessage({
      event: 'pusher:error',
      data: JSON.stringify({ code: 4001, message: 'Application does not exist' }),
    });
    expect(ctx.rejections).toContain(4001);
    expect(ws2.closed[0]).toMatchObject({ code: 4001 });

    const third = ctx.timers.runNext();
    expect(third?.ms).toBe(2000);
    const ws3 = ctx.fake.sockets[2];
    expect(ws3).toBeDefined();
    ws3.emitMessage({ event: 'pusher:connection_established', data: JSON.stringify({}) });
    expect(ws3.closed[0]).toMatchObject({ code: 4000 });
    ctx.client.stop();
  });

  it('timeout koneksi/subscribe menutup socket dan reconnect', async () => {
    const ctx = makeClient();
    ctx.client.start();
    const ws = ctx.fake.sockets[0];
    const timeout = ctx.timers.runNext();
    expect(timeout?.ms).toBe(15_000);
    expect(ws.closed[0]).toMatchObject({ code: 4000 });
    expect(ctx.timers.nextEntry()?.ms).toBe(1000);
    ctx.client.stop();
  });

  it('stop membatalkan timer dan tidak reconnect lagi', async () => {
    const ctx = makeClient();
    ctx.client.start();
    const ws = ctx.fake.sockets[0];
    const connectTimeout = ctx.timers.runNext();
    expect(connectTimeout?.ms).toBe(15_000);
    expect(ctx.timers.pending.size).toBe(1);
    ctx.client.stop();
    expect(ctx.client.getStatus()).toBe('disabled');
    expect(ctx.timers.pending.size).toBe(0);
    ws.emitClose();
    expect(ctx.timers.pending.size).toBe(0);
    expect(ctx.fake.sockets).toHaveLength(1);
  });
});
