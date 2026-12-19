import { describe, expect, it, vi } from 'vitest';
import {
  buildPusherUrl,
  buildSubscriptionMessage,
  createRealtime,
  normalizeWebSocketBaseUrl,
  parsePusherMessage,
  reconnectDelay,
  toPrivateChannel,
} from './realtime';
import type { RealtimeEvent, RealtimeStatus, WebSocketLike } from './realtime';
import type { FetchLike } from './http';

class FakeSocket implements WebSocketLike {
  readonly url: string;
  readonly sent: string[] = [];
  closed = false;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;

  constructor(url: string) {
    this.url = url;
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.closed = true;
  }

  emit(payload: unknown): void {
    this.onmessage?.({ data: typeof payload === 'string' ? payload : JSON.stringify(payload) });
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('realtime helpers', () => {
  it('normalizes WebSocket base URLs and builds Pusher URLs', () => {
    expect(normalizeWebSocketBaseUrl('http://localhost:8083/')).toBe('ws://localhost:8083');
    expect(normalizeWebSocketBaseUrl('https://ws.example.com/')).toBe('wss://ws.example.com');
    expect(normalizeWebSocketBaseUrl('ws://localhost:8083')).toBe('ws://localhost:8083');
    expect(buildPusherUrl('ws://localhost:8083', 'dev-local-key')).toBe(
      'ws://localhost:8083/app/dev-local-key?protocol=7&client=js&version=8.4.0&flash=false',
    );
    expect(buildPusherUrl('', 'key')).toBeNull();
    expect(buildPusherUrl('ws://x', '')).toBeNull();
  });

  it('prefixes private channels once and builds subscribe messages', () => {
    expect(toPrivateChannel('room.abc')).toBe('private-room.abc');
    expect(toPrivateChannel('private-room.abc')).toBe('private-room.abc');
    expect(JSON.parse(buildSubscriptionMessage('private-room.abc', 'key:sig'))).toEqual({
      event: 'pusher:subscribe',
      data: { auth: 'key:sig', channel: 'private-room.abc' },
    });
  });

  it('parses pusher messages and JSON-string event payloads', () => {
    expect(
      parsePusherMessage(
        JSON.stringify({
          event: 'room.state',
          channel: 'private-room.r1',
          data: JSON.stringify({ remaining_seconds: 3120 }),
        }),
      ),
    ).toEqual({ event: 'room.state', channel: 'private-room.r1', data: { remaining_seconds: 3120 } });
    expect(parsePusherMessage(JSON.stringify({ event: 'pusher:ping', data: {} }))).toEqual({
      event: 'pusher:ping',
      data: {},
      channel: undefined,
    });
    expect(parsePusherMessage('not json')).toBeNull();
    expect(parsePusherMessage(JSON.stringify({ data: {} }))).toBeNull();
  });

  it('computes exponential reconnect delays capped at the maximum', () => {
    expect(reconnectDelay(0, 1000, 30000)).toBe(1000);
    expect(reconnectDelay(1, 1000, 30000)).toBe(2000);
    expect(reconnectDelay(5, 1000, 30000)).toBe(30000);
    expect(reconnectDelay(10, 1000, 30000)).toBe(30000);
  });
});

describe('createRealtime', () => {
  it('connects, authorizes private channels with the bearer token and forwards events', async () => {
    const sockets: FakeSocket[] = [];
    const events: RealtimeEvent[] = [];
    const statuses: RealtimeStatus[] = [];
    const authRequests: Array<{ url: string; body: string; auth: string }> = [];
    const fetchImpl: FetchLike = async (url, init) => {
      authRequests.push({
        url,
        body: String(init?.body ?? ''),
        auth: (init?.headers as Record<string, string>).Authorization,
      });
      return jsonResponse({ auth: 'dev-local-key:signature' });
    };

    const client = createRealtime({
      wsUrl: 'ws://localhost:8083',
      appKey: 'dev-local-key',
      authUrl: 'http://localhost:8080/broadcasting/auth',
      token: 'dev_token_123',
      channels: ['room.room-1'],
      fetchImpl,
      webSocketFactory: (url) => {
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket;
      },
      onEvent: (event) => events.push(event),
      onStatus: (status) => statuses.push(status),
    });

    client.start();
    expect(client.getStatus()).toBe('connecting');
    expect(sockets).toHaveLength(1);
    expect(sockets[0].url).toBe(
      'ws://localhost:8083/app/dev-local-key?protocol=7&client=js&version=8.4.0&flash=false',
    );

    sockets[0].emit({
      event: 'pusher:connection_established',
      data: JSON.stringify({ socket_id: '123.456' }),
    });
    await vi.waitFor(() => expect(sockets[0].sent).toHaveLength(1));

    expect(authRequests).toHaveLength(1);
    expect(authRequests[0].url).toBe('http://localhost:8080/broadcasting/auth');
    expect(authRequests[0].auth).toBe('Bearer dev_token_123');
    const form = new URLSearchParams(authRequests[0].body);
    expect(form.get('socket_id')).toBe('123.456');
    expect(form.get('channel_name')).toBe('private-room.room-1');
    expect(JSON.parse(sockets[0].sent[0])).toEqual({
      event: 'pusher:subscribe',
      data: { auth: 'dev-local-key:signature', channel: 'private-room.room-1' },
    });

    sockets[0].emit({
      event: 'pusher_internal:subscription_succeeded',
      channel: 'private-room.room-1',
      data: {},
    });
    expect(client.getStatus()).toBe('connected');
    expect(statuses).toContain('connected');

    sockets[0].emit({
      event: 'room.state',
      channel: 'private-room.room-1',
      data: JSON.stringify({ remaining_seconds: 3120, tablet_locked: false }),
    });
    expect(events).toEqual([
      {
        channel: 'private-room.room-1',
        event: 'room.state',
        data: { remaining_seconds: 3120, tablet_locked: false },
      },
    ]);

    sockets[0].emit({ event: 'pusher:ping', data: {} });
    expect(JSON.parse(sockets[0].sent[1])).toEqual({ event: 'pusher:pong', data: {} });

    client.stop();
    expect(client.getStatus()).toBe('stopped');
    expect(sockets[0].closed).toBe(true);
  });

  it('falls back to polling when there is no WS configuration', () => {
    const statuses: RealtimeStatus[] = [];
    const client = createRealtime({
      wsUrl: '',
      appKey: '',
      token: 'tok',
      channels: ['room.r1'],
      onStatus: (status) => statuses.push(status),
    });
    client.start();
    expect(client.getStatus()).toBe('polling');
    expect(statuses).toEqual(['polling']);
    client.stop();
  });

  it('falls back to polling on auth failure and reconnects with backoff', async () => {
    vi.useFakeTimers();
    try {
      const sockets: FakeSocket[] = [];
      const client = createRealtime({
        wsUrl: 'ws://localhost:8083',
        appKey: 'key',
        token: 'expired',
        channels: ['room.r1'],
        fetchImpl: async () => jsonResponse({ message: 'Unauthorized' }, 403),
        webSocketFactory: (url) => {
          const socket = new FakeSocket(url);
          sockets.push(socket);
          return socket;
        },
        reconnectBaseMs: 100,
        reconnectMaxMs: 1000,
      });

      client.start();
      expect(sockets).toHaveLength(1);
      sockets[0].emit({
        event: 'pusher:connection_established',
        data: JSON.stringify({ socket_id: '1.2' }),
      });
      await vi.advanceTimersByTimeAsync(0);

      expect(client.getStatus()).toBe('polling');
      expect(sockets[0].closed).toBe(true);

      await vi.advanceTimersByTimeAsync(100);
      expect(sockets).toHaveLength(2);

      client.stop();
      expect(client.getStatus()).toBe('stopped');
    } finally {
      vi.useRealTimers();
    }
  });

  it('falls back to polling when the socket errors', async () => {
    vi.useFakeTimers();
    try {
      const sockets: FakeSocket[] = [];
      const client = createRealtime({
        wsUrl: 'ws://localhost:8083',
        appKey: 'key',
        token: 'tok',
        channels: ['room.r1'],
        webSocketFactory: (url) => {
          const socket = new FakeSocket(url);
          sockets.push(socket);
          return socket;
        },
        reconnectBaseMs: 500,
        reconnectMaxMs: 500,
      });
      client.start();
      sockets[0].onerror?.({});
      expect(client.getStatus()).toBe('polling');
      expect(sockets[0].closed).toBe(true);
      await vi.advanceTimersByTimeAsync(500);
      expect(sockets).toHaveLength(2);
      client.stop();
    } finally {
      vi.useRealTimers();
    }
  });
});
