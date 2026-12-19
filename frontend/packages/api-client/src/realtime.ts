import { BROADCAST_AUTH_PATH } from '@karaoke/shared';
import { joinUrl } from './http';
import type { FetchLike } from './http';

export type RealtimeStatus = 'connecting' | 'connected' | 'polling' | 'stopped';

export interface RealtimeEvent {
  channel: string;
  event: string;
  data: unknown;
}

export interface WebSocketLike {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen?: ((event: unknown) => void) | null;
  onmessage?: ((event: { data: unknown }) => void) | null;
  onclose?: ((event: unknown) => void) | null;
  onerror?: ((event: unknown) => void) | null;
}

export type WebSocketFactory = (url: string) => WebSocketLike;

export interface RealtimeOptions {
  /** Reverb WebSocket base URL, e.g. ws://localhost:8083. Empty disables WS (polling only). */
  wsUrl: string;
  /** Reverb app key (REVERB_APP_KEY on the backend). */
  appKey: string;
  /** Broadcasting auth endpoint. Defaults to /broadcasting/auth relative to the current origin. */
  authUrl?: string;
  token: string;
  /** Channel names with or without the "private-" prefix. */
  channels: string[];
  fetchImpl?: FetchLike;
  webSocketFactory?: WebSocketFactory;
  reconnectBaseMs?: number;
  reconnectMaxMs?: number;
  onEvent?: (event: RealtimeEvent) => void;
  onStatus?: (status: RealtimeStatus) => void;
}

export interface RealtimeClient {
  start(): void;
  stop(): void;
  getStatus(): RealtimeStatus;
}

export function normalizeWebSocketBaseUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  return trimmed
    .replace(/^http:\/\//i, 'ws://')
    .replace(/^https:\/\//i, 'wss://')
    .replace(/\/+$/, '');
}

export function buildPusherUrl(wsUrl: string, appKey: string): string | null {
  const base = normalizeWebSocketBaseUrl(wsUrl);
  const key = appKey.trim();
  if (!base || !key) return null;
  return `${base}/app/${encodeURIComponent(key)}?protocol=7&client=js&version=8.4.0&flash=false`;
}

export function broadcastingAuthUrl(baseUrl = ''): string {
  return joinUrl(baseUrl, BROADCAST_AUTH_PATH);
}

export function toPrivateChannel(channel: string): string {
  const trimmed = channel.trim();
  return trimmed.startsWith('private-') ? trimmed : `private-${trimmed}`;
}

export function buildSubscriptionMessage(channel: string, auth: string, channelData?: string | null): string {
  const data: Record<string, string> = { auth, channel };
  if (channelData) data.channel_data = channelData;
  return JSON.stringify({ event: 'pusher:subscribe', data });
}

export function parsePusherMessage(
  raw: unknown,
): { event: string; data: unknown; channel?: string } | null {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const record = parsed as { event?: unknown; data?: unknown; channel?: unknown };
  if (typeof record.event !== 'string') return null;

  let data: unknown = record.data;
  if (typeof data === 'string') {
    const trimmed = data.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        data = JSON.parse(trimmed);
      } catch {
        // keep as raw string
      }
    }
  }
  return {
    event: record.event,
    data,
    channel: typeof record.channel === 'string' ? record.channel : undefined,
  };
}

export function reconnectDelay(attempt: number, baseMs = 1000, maxMs = 30000): number {
  const exponent = Math.max(0, Math.floor(attempt));
  return Math.min(maxMs, baseMs * 2 ** exponent);
}

export function createRealtime(options: RealtimeOptions): RealtimeClient {
  const fetchImpl: FetchLike =
    options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  const authUrl = options.authUrl ?? BROADCAST_AUTH_PATH;
  const wsFactory: WebSocketFactory =
    options.webSocketFactory ?? ((url) => new WebSocket(url) as unknown as WebSocketLike);
  const channels = options.channels.map(toPrivateChannel);
  const pusherUrl = buildPusherUrl(options.wsUrl, options.appKey);
  const baseMs = options.reconnectBaseMs ?? 1000;
  const maxMs = options.reconnectMaxMs ?? 30000;

  let status: RealtimeStatus = 'stopped';
  let stopped = true;
  let socket: WebSocketLike | null = null;
  let attempt = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let generation = 0;

  const setStatus = (next: RealtimeStatus): void => {
    if (status === next) return;
    status = next;
    options.onStatus?.(next);
  };

  const detach = (): void => {
    const current = socket;
    socket = null;
    if (!current) return;
    current.onopen = null;
    current.onmessage = null;
    current.onclose = null;
    current.onerror = null;
    try {
      current.close();
    } catch {
      // ignore close errors on already closed sockets
    }
  };

  const scheduleReconnect = (myGen: number): void => {
    if (stopped || myGen !== generation || reconnectTimer) return;
    setStatus('polling');
    const delay = reconnectDelay(attempt, baseMs, maxMs);
    attempt += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (!stopped && myGen === generation) connect(myGen);
    }, delay);
  };

  const fail = (myGen: number, ws: WebSocketLike): void => {
    if (stopped || myGen !== generation || ws !== socket) return;
    detach();
    scheduleReconnect(myGen);
  };

  const authorize = async (socketId: string, myGen: number, ws: WebSocketLike): Promise<boolean> => {
    for (const channel of channels) {
      if (stopped || myGen !== generation || ws !== socket) return false;
      let response: Response;
      try {
        response = await fetchImpl(authUrl, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/x-www-form-urlencoded',
            Authorization: `Bearer ${options.token}`,
          },
          body: new URLSearchParams({ socket_id: socketId, channel_name: channel }).toString(),
        });
      } catch {
        return false;
      }
      if (!response.ok) return false;
      let payload: { auth?: unknown; channel_data?: unknown };
      try {
        payload = (await response.json()) as { auth?: unknown; channel_data?: unknown };
      } catch {
        return false;
      }
      if (typeof payload.auth !== 'string' || !payload.auth) return false;
      const channelData = typeof payload.channel_data === 'string' ? payload.channel_data : null;
      ws.send(buildSubscriptionMessage(channel, payload.auth, channelData));
    }
    return true;
  };

  const connect = (myGen: number): void => {
    if (stopped || myGen !== generation) return;
    if (!pusherUrl) {
      setStatus('polling');
      return;
    }
    let ws: WebSocketLike;
    try {
      ws = wsFactory(pusherUrl);
    } catch {
      scheduleReconnect(myGen);
      return;
    }
    socket = ws;

    ws.onmessage = (event) => {
      const message = parsePusherMessage(event.data);
      if (!message) return;

      if (message.event === 'pusher:connection_established') {
        const data = message.data as { socket_id?: unknown } | null;
        const socketId = data && typeof data.socket_id === 'string' ? data.socket_id : null;
        if (!socketId) {
          fail(myGen, ws);
          return;
        }
        void authorize(socketId, myGen, ws).then((ok) => {
          if (!ok) fail(myGen, ws);
        });
        return;
      }

      if (message.event === 'pusher:ping') {
        try {
          ws.send(JSON.stringify({ event: 'pusher:pong', data: {} }));
        } catch {
          // ignore send errors; onclose will trigger reconnect
        }
        return;
      }

      if (message.event === 'pusher_internal:subscription_succeeded') {
        attempt = 0;
        setStatus('connected');
        return;
      }

      if (message.event === 'pusher:error' || message.event === 'pusher_internal:subscription_error') {
        fail(myGen, ws);
        return;
      }

      if (message.event.startsWith('pusher:') || message.event.startsWith('pusher_internal:')) return;

      options.onEvent?.({
        channel: message.channel ?? channels[0] ?? '',
        event: message.event,
        data: message.data,
      });
    };
    ws.onerror = () => fail(myGen, ws);
    ws.onclose = () => fail(myGen, ws);
  };

  return {
    start() {
      if (!stopped) return;
      stopped = false;
      generation += 1;
      attempt = 0;
      if (!pusherUrl) {
        setStatus('polling');
        return;
      }
      setStatus('connecting');
      connect(generation);
    },
    stop() {
      stopped = true;
      generation += 1;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      detach();
      setStatus('stopped');
    },
    getStatus() {
      return status;
    },
  };
}
